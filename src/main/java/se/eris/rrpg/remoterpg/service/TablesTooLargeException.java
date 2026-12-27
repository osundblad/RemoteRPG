package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;

/**
 * The tables of the projects a campaign links to are larger together than they can be to be rolled on
 * ({@link Limit#CAMPAIGN_TABLE_BYTES}). Its message is the problem of a derived value that rolls one.
 */
final class TablesTooLargeException extends IllegalArgumentException {

    private static final String NOT_WORKED_OUT = "Not worked out: the tables of the campaign's projects are ";

    private final String sizes;

    TablesTooLargeException(long bytes, long most) {
        this("%s MB together and can be at most %s MB".formatted(GeneratorService.megabytes(bytes),
                GeneratorService.megabytes(most)));
    }

    private TablesTooLargeException(String sizes) {
        super(NOT_WORKED_OUT + sizes + ". The GM can remove a project");
        this.sizes = sizes;
    }

    /** What a GM who rolls a form on the tables is told. */
    @NonNull String toRoll() {
        return "The tables of the campaign's projects are " + sizes + ". Remove a project to roll this";
    }

    /** Whether a derived value's problem is this one, whatever the sizes. */
    static boolean isProblem(String problem) {
        return problem.startsWith(NOT_WORKED_OUT);
    }
}
