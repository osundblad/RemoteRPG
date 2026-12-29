package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;

/**
 * The tables of the projects a campaign links to are larger together than they can be to be rolled on
 * ({@link Limit#CAMPAIGN_TABLE_BYTES}). Its message is the problem of a derived value that rolls one.
 */
final class TablesTooLargeException extends IllegalArgumentException {

    private static final String NOT_WORKED_OUT = "Not worked out: the tables of the campaign's projects are ";

    private final String size;
    private final String most;

    TablesTooLargeException(long size, long most) {
        this(GeneratorService.megabytes(size), GeneratorService.megabytes(most));
    }

    private TablesTooLargeException(String size, String most) {
        super(NOT_WORKED_OUT + together(size, most) + ". The GM can remove a project");
        this.size = size;
        this.most = most;
    }

    private static String together(String size, String most) {
        return size + " MB together and can be at most " + most + " MB";
    }

    /** What a GM who rolls a form on the tables is told. */
    @NonNull String toRoll() {
        return "The tables of the campaign's projects are " + together(size, most) + ". Remove a project to roll this";
    }

    /** What whoever rolls on one project by itself is told. */
    @NonNull String toRollOnOne() {
        return "This project's tables are " + size + " MB and can be at most " + most
                + " MB to be rolled on. Delete some, or put some in another project";
    }

    /** Whether a derived value's problem is this one, whatever the sizes. */
    static boolean isProblem(String problem) {
        return problem.startsWith(NOT_WORKED_OUT);
    }
}
