package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.time.Duration;
import java.util.function.LongSupplier;

/**
 * How much one roll may do. The depth limit stops a table that keeps rolling itself, but not one that fans out: a
 * table rolling two tables that each roll two tables, forty levels down, would roll about a trillion tables. A roll
 * stops once it has rolled {@link #MAX_TABLE_ROLLS} tables, or a result would grow past {@link #MAX_RESULT_LENGTH}
 * characters; the length is checked while the result is put together, so a too long one is never built.
 * <p>
 * Everything a request rolls also shares one {@link Output}: the rolls of a form's tags, each of the times it rolls,
 * the results and attribute values made on the way, and the time it rolls. That bounds what a request may make in
 * all, however its tables are written. All the limits are far beyond any table written by hand. The time is checked
 * while the request rolls (for each table rolled and each expression worked out, see {@link Output#timed}), not only
 * once it is done, so work that makes nothing, such as the conditions of very many rows, stops in time too.
 */
public final class RollBudget {

    public static final int MAX_TABLE_ROLLS = 10_000;
    public static final int MAX_RESULT_LENGTH = 100_000;
    /** The characters one request may make in all, see {@link Output}. */
    public static final long MAX_OUTPUT = 5_000_000;
    /**
     * How long one request may roll, see {@link Output}: the limits above bound what a roll makes, not the work of
     * checking each row's conditions on the way, which a table of very many rows can make long.
     */
    public static final Duration MAX_DURATION = Duration.ofSeconds(5);

    private final Output output;
    private int tableRolls;

    /** A budget with an {@link Output} of its own: a request that rolls once. */
    public RollBudget() {
        this(new Output());
    }

    /** A budget for one roll of a request whose rolls share {@code output}. */
    public RollBudget(Output output) {
        this.output = output;
    }

    /** Counts a roll on the table; fails once the roll has rolled too many tables. */
    public void spend(String tableName) {
        if (++tableRolls > MAX_TABLE_ROLLS) {
            throw new RollTooLargeException("The roll rolled more than %d tables, last [%s]"
                    .formatted(MAX_TABLE_ROLLS, tableName));
        }
        output.spend(tableName, 1);
    }

    /** Fails when a result of the table would grow to {@code length} characters, too long. */
    public void checkLength(String tableName, long length) {
        if (length > MAX_RESULT_LENGTH) {
            throw new RollTooLargeException("The result of [%s] is longer than %d characters"
                    .formatted(tableName, MAX_RESULT_LENGTH));
        }
    }

    /** Counts {@code characters} made by a roll on the table against the request's {@link Output}. */
    public void made(String tableName, long characters) {
        output.spend(tableName, characters);
    }

    /** Fails once the request has rolled for longer than its time limit, see {@link Output#checkTime}. */
    public void checkTime(String tableName) {
        output.checkTime(tableName);
    }

    /**
     * What all the rolls of one request make together, counted in characters: each result and attribute value as it
     * is made (a result rolled inside another is made again as part of it), one for each attribute value and each
     * table rolled, so that empty ones count too. A request fails once it passes {@link #MAX_OUTPUT}.
     */
    public static final class Output {

        private final long deadline;
        private final Duration duration;
        private final LongSupplier clock;
        private long spent;

        public Output() {
            this(MAX_DURATION);
        }

        /** With another time limit than {@link #MAX_DURATION}, for tests. */
        public Output(Duration duration) {
            this(duration, System::nanoTime);
        }

        /** With another time limit, measured on {@code clock} (nanoseconds, as {@link System#nanoTime}), for tests. */
        public Output(Duration duration, LongSupplier clock) {
            this.duration = duration;
            this.clock = clock;
            this.deadline = clock.getAsLong() + duration.toNanos();
        }

        /**
         * Counts {@code characters} made by a roll on {@code what}; fails once the request has made too much, or has
         * rolled for longer than {@link #MAX_DURATION}.
         */
        public void spend(String what, long characters) {
            spent += characters;
            if (spent > MAX_OUTPUT) {
                throw new RollTooLargeException("The roll made more than %d characters, last [%s]"
                        .formatted(MAX_OUTPUT, what));
            }
            checkTime(what);
        }

        /** Fails once the request has rolled for longer than its time limit, {@code what} being the table last rolled. */
        public void checkTime(String what) {
            if (timeUp()) {
                throw tookTooLong("[" + what + "]");
            }
        }

        /** Whether the request has rolled for longer than its time limit. */
        public boolean timeUp() {
            return clock.getAsLong() > deadline;
        }

        /**
         * Whether the request has made more than {@link #MAX_OUTPUT} or rolled for longer than its time limit, so that
         * anything more it rolls fails.
         */
        public boolean exhausted() {
            return spent > MAX_OUTPUT || timeUp();
        }

        /**
         * The evaluator, failing before it works out an expression once the request has rolled for too long. Every
         * expression of a roll goes through it: a row's conditions and expressions, the {@code ${...}} of its result and
         * attributes, and a form's own expressions, which wait pass after pass for the variables they read.
         */
        public Evaluator timed(Evaluator evaluator) {
            return evaluator instanceof Timed timed && timed.output == this ? evaluator : new Timed(evaluator, this);
        }

        private @NonNull RollTooLargeException tookTooLong(String last) {
            return new RollTooLargeException("The roll took more than %d seconds, last %s"
                    .formatted(duration.toSeconds(), last));
        }

        private record Timed(Evaluator evaluator, Output output) implements Evaluator {

            /** How much of the expression the error shows. */
            private static final int SHOWN = 40;

            @Override
            public int random(int range) {
                return evaluator.random(range);
            }

            @Override
            public String evalExpression(String expression, VariableContext variables) {
                checkTime(expression);
                return evaluator.evalExpression(expression, variables);
            }

            @Override
            public String evalExpression(String expression, VariableContext variables,
                                         DiceExpression.TableRoller tables) {
                checkTime(expression);
                return evaluator.evalExpression(expression, variables, tables);
            }

            private void checkTime(String expression) {
                if (output.timeUp()) {
                    throw output.tookTooLong("${%s}".formatted(expression.length() <= SHOWN
                            ? expression : expression.substring(0, SHOWN) + "..."));
                }
            }
        }
    }

    /** A roll that would take too long or grow too large; reported to the user like any other table error. */
    public static class RollTooLargeException extends IllegalStateException {
        RollTooLargeException(String message) {
            super(message);
        }
    }
}
