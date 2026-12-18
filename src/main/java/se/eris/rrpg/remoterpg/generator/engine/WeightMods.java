package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.function.IntUnaryOperator;
import java.util.function.Predicate;
import java.util.stream.Stream;

/**
 * Changes an entry's weight while a parameter is set, or while a condition {@code ${expression}} (read with the
 * roll's variables, e.g. {@code ${$sty < 13}}) is true: {@code =N}, {@code *N}, {@code *N/M}, {@code /N}, {@code +N},
 * {@code -N} or {@code X} (never). Several apply in that order.
 */
public class WeightMods {

    private static final WeightMods EMPTY_WEIGHT_MODS = new WeightMods(Map.of());

    private final Map<Parameter, Modifier> mods;
    private final List<Condition> conditions;

    /** A modifier that applies while {@code expression} is true. */
    public record Condition(String expression, Modifier modifier) {
    }

    /** {@code ${expression}}: a key that is a condition rather than a parameter. */
    public static boolean isCondition(String key) {
        String trimmed = key.strip();
        return trimmed.startsWith("${") && trimmed.endsWith("}");
    }

    /** The expression of a condition key {@code ${expression}}. */
    public static @NonNull String conditionExpression(String key) {
        String trimmed = key.strip();
        return trimmed.substring(2, trimmed.length() - 1).strip();
    }

    public static @NonNull WeightMods empty() {
        return EMPTY_WEIGHT_MODS;
    }

    public static @NonNull WeightMods from(@Nullable Map<String, String> weightMods) {
        if (weightMods == null) {
            return empty();
        }
        Map<Parameter, Modifier> map = new LinkedHashMap<>();
        List<Condition> conditions = new ArrayList<>();
        weightMods.forEach((key, value) -> {
            if (isCondition(key)) {
                String expression = conditionExpression(key);
                if (expression.isEmpty()) {
                    throw new IllegalArgumentException("Empty weight condition");
                }
                conditions.add(new Condition(expression, Modifier.from(value)));
            } else {
                map.put(Parameter.of(key), Modifier.from(value));
            }
        });
        return new WeightMods(map, conditions);
    }

    public WeightMods(Map<Parameter, Modifier> mods) {
        this(mods, List.of());
    }

    public WeightMods(Map<Parameter, Modifier> mods, List<Condition> conditions) {
        this.mods = mods;
        this.conditions = List.copyOf(conditions);
    }

    /** The weight with the mods of the set parameters and of the conditions that {@code holds}. */
    public int getAdaptedWeight(int weight, Parameters parameters, Predicate<String> holds) {
        int applied = weight;
        List<Modifier> active = Stream.concat(
                        mods.entrySet().stream().filter(e -> parameters.contains(e.getKey())).map(Map.Entry::getValue),
                        conditions.stream().filter(c -> holds.test(c.expression())).map(Condition::modifier))
                .sorted()
                .toList();
        for (Modifier modifier : active) {
            applied = modifier.applyAsInt(applied);
        }
        return applied;
    }

    /**
     * The operators a modifier starts with, in the order they apply: setting the weight comes first and never
     * ({@code X}) last, whatever order they are written in. Each makes its operation from the modifier's text.
     */
    enum Op {
        SET('=', 0, operator -> {
            int n = number(operator);
            return v -> n;
        }),
        MULTIPLY('*', 1, operator -> multiplication(operator.substring(1).trim())),
        DIVIDE('/', 2, operator -> {
            int n = number(operator);
            if (n == 0) {
                throw new IllegalArgumentException("Division by zero in [%s]".formatted(operator));
            }
            // Dividing lowers a weight but never to 0 (that is "=0" or "X"), and leaves a 0 at 0.
            return v -> v <= 0 ? v : Math.max(1, v / n);
        }),
        ADD('+', 3, operator -> {
            int n = number(operator);
            return v -> withinInt((long) v + n);
        }),
        SUBTRACT('-', 4, operator -> {
            int n = number(operator);
            return v -> withinInt((long) v - n);
        }),
        NEVER('X', Integer.MAX_VALUE, _ -> _ -> 0);

        private final char symbol;
        private final int sortOrder;
        private final Function<String, IntUnaryOperator> factory;

        Op(char symbol, int sortOrder, Function<String, IntUnaryOperator> factory) {
            this.symbol = symbol;
            this.sortOrder = sortOrder;
            this.factory = factory;
        }

        /** The operator a modifier's text starts with. */
        static Op of(String operator) {
            for (Op op : values()) {
                if (!operator.isEmpty() && operator.charAt(0) == op.symbol) {
                    return op;
                }
            }
            throw new IllegalArgumentException("Unknown operator [%s]".formatted(operator));
        }

        /** The number after the operator ({@code 3} of {@code +3}). */
        private static int number(String operator) {
            return Integer.parseInt(operator.substring(1).trim());
        }
    }

    /**
     * {@code v * n / m}, which may lower the weight (*1/2) as well as raise it, kept within what a weight can be: at
     * least 0, and at most the largest int rather than overflowing.
     */
    private static int times(int v, int n, int m) {
        return Math.clamp((long) v * n / m, 0, Integer.MAX_VALUE);
    }

    /**
     * A sum as an int, at most the largest rather than wrapping round to a negative weight (which counts as 0, and
     * would leave the row out). Below 0 it stays: a later modifier adds to what it is.
     */
    private static int withinInt(long sum) {
        return Math.clamp(sum, Integer.MIN_VALUE, Integer.MAX_VALUE);
    }

    private static IntUnaryOperator multiplication(String expression) {
        String[] parts = expression.split("/");
        return switch (parts.length) {
            case 1 -> {
                int n = Integer.parseInt(parts[0].trim());
                yield v -> times(v, n, 1);
            }
            case 2 -> {
                int n = Integer.parseInt(parts[0].trim());
                int m = Integer.parseInt(parts[1].trim());
                if (m == 0) {
                    throw new IllegalArgumentException("Division by zero in [*%s]".formatted(expression));
                }
                yield v -> times(v, n, m);
            }
            default -> throw new IllegalArgumentException(
                    "Unsupported operator multiple '/' in [*%s]".formatted(expression));
        };
    }

    public record Modifier(int sortOrder, IntUnaryOperator operator) implements IntUnaryOperator, Comparable<Modifier> {

        public static @NonNull Modifier from(String operatorString) {
            if (operatorString == null || operatorString.isBlank()) {
                throw new IllegalArgumentException("Empty weight modifier");
            }
            String trimmed = operatorString.trim();
            Op op = Op.of(trimmed);
            return new Modifier(op.sortOrder, op.factory.apply(trimmed));
        }

        @Override
        public int applyAsInt(int value) {
            return operator.applyAsInt(value);
        }

        @Override
        public int compareTo(Modifier m) {
            return Integer.compare(sortOrder, m.sortOrder);
        }
    }
}
