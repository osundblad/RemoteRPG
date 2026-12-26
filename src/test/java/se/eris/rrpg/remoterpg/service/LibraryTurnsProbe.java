package se.eris.rrpg.remoterpg.service;

/** Lets tests of other packages hold up the changes of the image library, and see who waits. */
public final class LibraryTurnsProbe {

    private LibraryTurnsProbe() {
    }

    /** Takes the turn, for the transaction under way. */
    public static void take(LibraryTurns turns) {
        turns.take();
    }

    /** How many wait for their turn. */
    public static int waiting(LibraryTurns turns) {
        return turns.waiting();
    }
}
