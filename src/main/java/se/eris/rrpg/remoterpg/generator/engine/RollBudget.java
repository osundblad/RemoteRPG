package se.eris.rrpg.remoterpg.generator.engine;

/**
 * How much one roll may do. The depth limit stops a table that keeps rolling itself, but not one that fans out: a
 * table rolling two tables that each roll two tables, forty levels down, would roll about a trillion tables. A roll
 * stops once it has rolled {@link #MAX_TABLE_ROLLS} tables, or its result grows past {@link #MAX_RESULT_LENGTH}
 * characters. Both are far beyond any table written by hand.
 */
public final class RollBudget {

    public static final int MAX_TABLE_ROLLS = 10_000;
    public static final int MAX_RESULT_LENGTH = 100_000;

    private int tableRolls;

    /** Counts a roll on the table; fails once the roll has rolled too many tables. */
    public void spend(String tableName) {
        if (++tableRolls > MAX_TABLE_ROLLS) {
            throw new RollTooLargeException("The roll rolled more than %d tables, last [%s]"
                    .formatted(MAX_TABLE_ROLLS, tableName));
        }
    }

    /** Fails when a result has grown too long. */
    public void checkLength(String tableName, String result) {
        if (result.length() > MAX_RESULT_LENGTH) {
            throw new RollTooLargeException("The result of [%s] is longer than %d characters"
                    .formatted(tableName, MAX_RESULT_LENGTH));
        }
    }

    /** A roll that would take too long or grow too large; reported to the user like any other table error. */
    public static class RollTooLargeException extends IllegalStateException {
        RollTooLargeException(String message) {
            super(message);
        }
    }
}
