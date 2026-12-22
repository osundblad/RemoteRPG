package db.migration;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import se.eris.rrpg.remoterpg.service.DisplayNames;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Users' display names are unique by what they show ({@link DisplayNames#key}) rather than by their lower case, and
 * the names stored before are tidied as a name given now is ({@link DisplayNames#tidied}): without direction controls
 * and other invisible characters that take part in nothing, composed, with one space for each run of blanks.
 * <ul>
 *     <li>Each user's name is tidied (and cut to the longest a name may be). One that is left empty, or that looks
 *     like an admin's only now (what hid the word is gone, or a look-alike letter is newly known) while its user is
 *     no approved admin, becomes "Player" with the first free number. A name that looked like an admin's already
 *     before is left so: it was given to an admin or a superadmin, and the superadmins, named in the configuration,
 *     are not known here.</li>
 *     <li>When two names then have the same key, a name that the tidying left as it was keeps it before one it
 *     changed, and of those alike the user made first (then by id) keeps it. The others get the first number that
 *     makes a free key: " 2", " 3"... after the name, cut so that it fits; the keys of the names kept are taken
 *     first, so no one keeps a name only to lose it to a renamed one.</li>
 *     <li>A renamed user's members in campaigns get the new name, as a rename gives it them, and guests' names are
 *     tidied too ("Player" for one left empty or looking like an admin's only now).</li>
 *     <li>The key is stored with each name, unique in the database, in place of the unique lower case.</li>
 * </ul>
 * It tidies and keys with the app's own {@link DisplayNames}, a class of plain functions with no beans or database
 * behind it: the stored key must be the one the app works out for a name, or no user would be found by theirs. Should
 * those rules change later, a migration of their own works the keys out again; this one, run later on an old backup,
 * then keys as the app of that time does. Only the check of admins' names as it was before this migration is copied
 * here ({@link #lookedLikeAdminBefore}), as it must stay what it was.
 */
public class V125__display_name_keys extends BaseJavaMigration {

    private static final Set<String> ANYWHERE = Set.of("admin", "moderator");
    private static final Set<String> WORDS = Set.of("staff", "root", "system");
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern NOT_LETTERS = Pattern.compile("[^a-z]+");
    private static final String PLAYER = "Player";

    /** A user as stored, and what becomes of their name. */
    private static final class User {
        final UUID id;
        final String stored;
        final boolean approvedAdmin;
        /** The name tidied, or null when it cannot be kept. */
        final String tidied;
        String name;

        User(UUID id, String stored, boolean approvedAdmin) {
            this.id = id;
            this.stored = stored;
            this.approvedAdmin = approvedAdmin;
            this.tidied = usable(stored, approvedAdmin);
        }

        boolean unchanged() {
            return stored.equals(tidied);
        }
    }

    @Override
    public void migrate(Context context) throws Exception {
        Connection connection = context.getConnection();
        try (Statement ddl = connection.createStatement()) {
            ddl.execute("ALTER TABLE app_user ADD COLUMN display_name_key TEXT");
            ddl.execute("DROP INDEX app_user_display_name");
        }
        List<User> users = new ArrayList<>();
        try (Statement select = connection.createStatement();
             ResultSet rows = select.executeQuery(
                     "SELECT id, display_name, admin, status FROM app_user ORDER BY created_at, id")) {
            while (rows.next()) {
                users.add(new User(rows.getObject("id", UUID.class), rows.getString("display_name"),
                        rows.getBoolean("admin") && "APPROVED".equals(rows.getString("status"))));
            }
        }
        named(users);
        try (PreparedStatement update = connection.prepareStatement(
                "UPDATE app_user SET display_name = ?, display_name_key = ? WHERE id = ?")) {
            for (User user : users) {
                update.setString(1, user.name);
                update.setString(2, DisplayNames.key(user.name));
                update.setObject(3, user.id);
                update.addBatch();
            }
            update.executeBatch();
        }
        renameMembers(connection, users);
        tidyGuests(connection);
        try (Statement ddl = connection.createStatement()) {
            ddl.execute("ALTER TABLE app_user ALTER COLUMN display_name_key SET NOT NULL");
            ddl.execute("CREATE UNIQUE INDEX app_user_display_name_key ON app_user (display_name_key)");
        }
    }

    /** Gives each user (in the order they were made) their name, as the class description says. */
    private static void named(List<User> users) {
        Set<String> taken = new HashSet<>();
        List<User> keeping = users.stream().filter(user -> user.tidied != null)
                .sorted(Comparator.comparing((User user) -> !user.unchanged())) // stable: then as made
                .toList();
        for (User user : keeping) {
            if (taken.add(DisplayNames.key(user.tidied))) {
                user.name = user.tidied;
            }
        }
        for (User user : users) {
            if (user.name == null) {
                user.name = free(user.tidied == null ? PLAYER : user.tidied, user, taken);
            }
        }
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
            if (!base.equals(PLAYER) && usable(candidate, user.approvedAdmin) == null) {
                base = PLAYER;
                n = 0;
            } else if (taken.add(DisplayNames.key(candidate))) {
                return candidate;
            }
        }
    }

    /**
     * The name tidied and cut to fit, or null when nothing is left of it or it looks like an admin's only now and the
     * user is no approved admin.
     */
    private static String usable(String stored, boolean approvedAdmin) {
        String tidied = DisplayNames.tidied(stored);
        if (tidied.length() > DisplayNames.MAX_LENGTH) {
            tidied = DisplayNames.tidied(tidied.substring(0, DisplayNames.MAX_LENGTH));
        }
        boolean refused = !approvedAdmin && DisplayNames.looksLikeAdmin(tidied) && !lookedLikeAdminBefore(stored);
        return tidied.isEmpty() || refused ? null : tidied;
    }

    /** Gives the members of the users whose name changed the new name. */
    private static void renameMembers(Connection connection, List<User> users) throws SQLException {
        try (PreparedStatement update = connection.prepareStatement(
                "UPDATE participant SET display_name = ? WHERE user_id = ? AND display_name <> ?")) {
            for (User user : users) {
                if (!user.name.equals(user.stored)) {
                    update.setString(1, user.name);
                    update.setObject(2, user.id);
                    update.setString(3, user.name);
                    update.addBatch();
                }
            }
            update.executeBatch();
        }
    }

    /** Tidies the names of the guests (the members with no user). */
    private static void tidyGuests(Connection connection) throws SQLException {
        record Guest(UUID id, String name) {
        }
        List<Guest> changed = new ArrayList<>();
        try (Statement select = connection.createStatement();
             ResultSet rows = select.executeQuery(
                     "SELECT id, display_name FROM participant WHERE user_id IS NULL")) {
            while (rows.next()) {
                String stored = rows.getString("display_name");
                String tidied = usable(stored, false);
                String name = tidied == null ? PLAYER : tidied;
                if (!name.equals(stored)) {
                    changed.add(new Guest(rows.getObject("id", UUID.class), name));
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

    /**
     * Whether the name looked like an admin's by the rule before this migration (a copy of it, as it was): its
     * letters lower case, accents off, digits, signs and Cyrillic and Greek look-alikes as Latin letters, with admin or
     * moderator anywhere in them or staff, root or system as a word.
     */
    static boolean lookedLikeAdminBefore(String name) {
        String decomposed = Normalizer.normalize(name, Normalizer.Form.NFKD);
        String unaccented = MARKS.matcher(decomposed).replaceAll("").toLowerCase(Locale.ROOT);
        StringBuilder plain = new StringBuilder(unaccented.length());
        for (char c : unaccented.toCharArray()) {
            plain.append(switch (c) {
                case '4', '@' -> 'a';
                case '1', '!', '|' -> 'i';
                case '0' -> 'o';
                case '3' -> 'e';
                case '5', '$' -> 's';
                case '7' -> 't';
                case '\u0430', '\u03b1' -> 'a';
                case '\u0501' -> 'd';
                case '\u0435', '\u0451', '\u0454', '\u03b5' -> 'e';
                case '\u0456', '\u0457', '\u04cf', '\u03b9', '\u03af' -> 'i';
                case '\u0458' -> 'j';
                case '\u043a', '\u03ba' -> 'k';
                case '\u043c' -> 'm';
                case '\u043d', '\u03b7' -> 'n';
                case '\u043e', '\u03bf', '\u03cc', '\u03c3' -> 'o';
                case '\u0440', '\u03c1' -> 'p';
                case '\u0433' -> 'r';
                case '\u0455' -> 's';
                case '\u0442', '\u03c4' -> 't';
                case '\u0441', '\u03f2' -> 'c';
                case '\u0443', '\u03b3' -> 'y';
                case '\u0445', '\u03c7' -> 'x';
                case '\u03bd' -> 'v';
                case '\u03c5', '\u03bc' -> 'u';
                default -> c;
            });
        }
        String letters = NOT_LETTERS.matcher(plain).replaceAll("");
        if (ANYWHERE.stream().anyMatch(letters::contains)) {
            return true;
        }
        for (String word : NOT_LETTERS.split(plain)) {
            if (WORDS.contains(word)) {
                return true;
            }
        }
        return false;
    }
}
