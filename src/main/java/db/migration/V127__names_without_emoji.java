package db.migration;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import se.eris.rrpg.remoterpg.service.DisplayNames;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * People's names hold no emoji (see AccessControl.md): the names stored before lose theirs, as a name a sign-in
 * provider gives does now.
 * <ul>
 *     <li>Each user's display name with an emoji loses it ({@link #withoutEmoji}). One left empty, or that looks like
 *     an admin's only now (an emoji between its letters kept a word apart) while its user is no approved admin,
 *     becomes "Player"; a name that looked like an admin's already before keeps its words, as it was given to an admin
 *     or a superadmin (the superadmins, named in the configuration, are not known here).</li>
 *     <li>When the new name has the key of another user's ({@link DisplayNames#key}), it gets the first number that
 *     makes a free one: " 2", " 3"... after it, cut so that it fits. The names of the users without emoji are taken
 *     first, so nobody loses theirs to a renamed one.</li>
 *     <li>A renamed user's members in campaigns get the new name, as a rename gives it them, and guests' names lose
 *     their emoji too ("Player" for one left empty or looking like an admin's only now).</li>
 * </ul>
 * The dice logs keep the names as they were when each line was written. What an emoji is is copied here
 * ({@link #isEmoji}), as it must stay what it was. The names are tidied, keyed and judged with the app's own
 * {@link DisplayNames}, as {@code V125__display_name_keys} does: the stored key must be the one the app works out for
 * a name, or no user would be found by theirs, and the name is judged on both sides by the same rule, so a later
 * change to it changes what both sides are compared by alike.
 */
public class V127__names_without_emoji extends BaseJavaMigration {

    private static final String PLAYER = "Player";
    /**
     * What a renamed user's key is for a moment, before their own id: no key starts with it, as a key holds no control
     * character.
     */
    private static final String PLACEHOLDER = "\u0001";
    /** The check marks and shields drawn as text, as {@code DisplayNames} had them when this migration was written. */
    private static final Set<Integer> SHIELDS = Set.of(0x2713, 0x2714, 0x1F5F8, 0x1F5F9, 0x1FBB1, 0x10102, 0x237B,
            0x2C71, 0x221A, 0x221B, 0x221C, 0x26C9, 0x26CA, 0x26E8, 0x101DB, 0x2616, 0x2617, 0x2B1F, 0x2B20, 0x2BC2,
            0x2BC3, 0x2BC4, 0x2B53, 0x2B54, 0x23B7, 0x0606, 0x0607, 0x27E4, 0x27E5);

    /** A user as stored, and what becomes of their name. */
    private record User(UUID id, String stored, String storedKey, boolean approvedAdmin) {
    }

    @Override
    public void migrate(Context context) throws Exception {
        Connection connection = context.getConnection();
        List<User> users = new ArrayList<>();
        try (Statement select = connection.createStatement();
             ResultSet rows = select.executeQuery(
                     "SELECT id, display_name, display_name_key, admin, status FROM app_user"
                             + " ORDER BY created_at, id")) {
            while (rows.next()) {
                users.add(new User(rows.getObject("id", UUID.class), rows.getString("display_name"),
                        rows.getString("display_name_key"),
                        rows.getBoolean("admin") && "APPROVED".equals(rows.getString("status"))));
            }
        }
        // The keys the users who keep their names hold, as stored and as worked out; a renamed user's own key is free
        Set<String> taken = new HashSet<>();
        users.stream().filter(user -> !holdsEmoji(user.stored())).forEach(user -> {
            taken.add(user.storedKey());
            taken.add(DisplayNames.key(user.stored()));
        });
        // The renamed users' keys are first moved out of the way, as one's new key can be another's old one
        try (PreparedStatement moveKey = connection.prepareStatement(
                "UPDATE app_user SET display_name_key = ? WHERE id = ?")) {
            for (User user : users) {
                if (holdsEmoji(user.stored())) {
                    moveKey.setString(1, PLACEHOLDER + user.id());
                    moveKey.setObject(2, user.id());
                    moveKey.addBatch();
                }
            }
            moveKey.executeBatch();
        }
        try (PreparedStatement updateUser = connection.prepareStatement(
                "UPDATE app_user SET display_name = ?, display_name_key = ? WHERE id = ?");
             PreparedStatement updateMembers = connection.prepareStatement(
                     "UPDATE participant SET display_name = ? WHERE user_id = ?")) {
            for (User user : users) {
                if (!holdsEmoji(user.stored())) {
                    continue;
                }
                String usable = usable(user.stored(), user.approvedAdmin());
                String name = free(usable == null ? PLAYER : usable, user, taken);
                updateUser.setString(1, name);
                updateUser.setString(2, DisplayNames.key(name));
                updateUser.setObject(3, user.id());
                updateUser.addBatch();
                updateMembers.setString(1, name);
                updateMembers.setObject(2, user.id());
                updateMembers.addBatch();
            }
            updateUser.executeBatch();
            updateMembers.executeBatch();
        }
        cleanGuests(connection);
    }

    /**
     * The name, else with the first number after it that makes a key no one has, cut to fit; "Player" with a number
     * when the cut makes one that looks like an admin's.
     */
    private static String free(String name, User user, Set<String> taken) {
        String base = name;
        for (int n = 1; ; n++) {
            String suffix = n == 1 ? "" : " " + n;
            String cut = base.length() + suffix.length() <= DisplayNames.MAX_LENGTH ? base
                    : DisplayNames.tidied(base.substring(0, DisplayNames.MAX_LENGTH - suffix.length()));
            String candidate = cut + suffix;
            if (!base.equals(PLAYER) && refused(candidate, user.stored(), user.approvedAdmin())) {
                base = PLAYER;
                n = 0;
            } else if (taken.add(DisplayNames.key(candidate))) {
                return candidate;
            }
        }
    }

    /**
     * The name without its emoji, cut to fit, or null when nothing else is left of it or it looks like an admin's only
     * now and its person is no approved admin.
     */
    static String usable(String stored, boolean approvedAdmin) {
        String name = withoutEmoji(stored);
        if (name.length() > DisplayNames.MAX_LENGTH) {
            name = DisplayNames.tidied(name.substring(0, DisplayNames.MAX_LENGTH));
        }
        return name.isEmpty() || refused(name, stored, approvedAdmin) ? null : name;
    }

    /** Whether the name looks like an admin's while the stored one it came from did not, and they are no admin. */
    private static boolean refused(String name, String stored, boolean approvedAdmin) {
        return !approvedAdmin && DisplayNames.looksLikeAdmin(name) && !DisplayNames.looksLikeAdmin(stored);
    }

    /** Takes the emoji out of the guests' names (the members with no user). */
    private static void cleanGuests(Connection connection) throws SQLException {
        record Guest(UUID id, String name) {
        }
        List<Guest> changed = new ArrayList<>();
        try (Statement select = connection.createStatement();
             ResultSet rows = select.executeQuery("SELECT id, display_name FROM participant WHERE user_id IS NULL")) {
            while (rows.next()) {
                String stored = rows.getString("display_name");
                if (holdsEmoji(stored)) {
                    String usable = usable(stored, false);
                    changed.add(new Guest(rows.getObject("id", UUID.class), usable == null ? PLAYER : usable));
                }
            }
        }
        try (PreparedStatement update = connection.prepareStatement(
                "UPDATE participant SET display_name = ? WHERE id = ?")) {
            for (Guest guest : changed) {
                update.setString(1, guest.name());
                update.setObject(2, guest.id());
                update.addBatch();
            }
            update.executeBatch();
        }
    }

    /** The name tidied without its emoji, and tidied again, as the joiners and selectors that went with them go too. */
    static String withoutEmoji(String name) {
        StringBuilder kept = new StringBuilder();
        DisplayNames.tidied(name).codePoints().filter(cp -> !isEmoji(cp)).forEach(kept::appendCodePoint);
        return DisplayNames.tidied(kept.toString());
    }

    static boolean holdsEmoji(String name) {
        return name != null && name.codePoints().anyMatch(V127__names_without_emoji::isEmoji);
    }

    /**
     * An emoji or a part of one, as {@code DisplayNames} judged it when this migration was written: a pictograph, a
     * character shown as an emoji by default, a skin tone, a regional indicator, the keycap and the other enclosing
     * marks, the emoji selector, or a check mark or a shield drawn as text.
     */
    private static boolean isEmoji(int cp) {
        return Character.isExtendedPictographic(cp) || Character.isEmojiPresentation(cp)
                || Character.isEmojiModifier(cp) || cp >= 0x1F1E6 && cp <= 0x1F1FF
                || Character.getType(cp) == Character.ENCLOSING_MARK || cp == 0xFE0F || SHIELDS.contains(cp);
    }
}
