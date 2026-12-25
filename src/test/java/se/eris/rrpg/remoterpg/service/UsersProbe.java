package se.eris.rrpg.remoterpg.service;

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
        return changes.kept();
    }
}
