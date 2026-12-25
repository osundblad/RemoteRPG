package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserIdentity;

import java.util.List;
import java.util.SortedSet;
import java.util.TreeSet;

/** What tests of the users kept in memory need of them. */
public final class UsersProbe {

    private UsersProbe() {
    }

    /**
     * Has the users kept again from the next question on: a change that another test rolled back leaves the database
     * to be asked for a while (see {@link UserChanges}).
     */
    public static void keepAgain(UserChanges changes) {
        changes.sure();
    }

    /** Whether the users are kept now. */
    public static boolean kept(UserChanges changes) {
        return changes.kept() != null;
    }

    /**
     * The users and their ways to sign in as kept, a line for each and for each way they are looked up by; null while
     * the database is asked.
     */
    public static @Nullable SortedSet<String> keptRows(UserChanges changes) {
        UserRows rows = changes.kept();
        return rows == null ? null : lines(rows);
    }

    /** As {@link #keptRows}, of these: all there are in the database. */
    public static SortedSet<String> rows(List<AppUser> users, List<UserIdentity> ways) {
        return lines(UserRows.of(users, ways));
    }

    private static SortedSet<String> lines(UserRows rows) {
        SortedSet<String> lines = new TreeSet<>();
        rows.users().forEach((id, user) -> lines.add("user " + id + ": " + user.getStatus() + " " + user.isAdmin()
                + " " + user.getTimesBlocked() + " " + user.getDisplayName() + " " + user.getSettings() + " "
                + user.getLastSignedInAt()));
        rows.ways().forEach((key, way) -> lines.add("way " + key + ": " + way.getId() + " " + way.getUserId() + " "
                + way.getEmail()));
        rows.waysOf().forEach((id, ways) -> ways.forEach(way -> lines.add("of " + id + ": " + way.getId())));
        rows.owners().forEach((way, id) -> lines.add("owner of " + way + ": " + id));
        return lines;
    }
}
