package se.eris.rrpg.remoterpg.generator.engine;

import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.IntUnaryOperator;
import java.util.stream.Collectors;

/**
 * Changes an entry's weight while a parameter is set: {@code =N}, {@code *N}, {@code *N/M}, {@code /N}, {@code +N},
 * {@code -N} or {@code X} (never). Several apply in that order.
 */
public class WeightMods {

    private static final WeightMods EMPTY_WEIGHT_MODS = new WeightMods(Map.of());

    private final Map<Parameter, Modifier> mods;

    public static WeightMods empty() {
        return EMPTY_WEIGHT_MODS;
    }

    public static WeightMods from(Map<String, String> weightMods) {
        if (weightMods == null) {
            return empty();
        }
        Map<Parameter, Modifier> map = weightMods.entrySet().stream()
                .collect(Collectors.toMap(e -> Parameter.of(e.getKey()), e -> Modifier.from(e.getValue())));
        return new WeightMods(map);
    }

    public WeightMods(Map<Parameter, Modifier> mods) {
        this.mods = mods;
    }

    public int getAdaptedWeight(int weight, Parameters parameters) {
        AtomicInteger appliedWeight = new AtomicInteger(weight);
        this.mods.entrySet().stream()
                .filter(e -> parameters.contains(e.getKey()))
                .map(Map.Entry::getValue)
                .sorted()
                .forEach(appliedWeight::updateAndGet);
        return appliedWeight.get();
    }

    public static IntUnaryOperator operator(String operator) {
        String value = operator.substring(1).trim();
        return switch (operator.substring(0, 1)) {
            case "=" -> {
                int n = Integer.parseInt(value);
                yield v -> n;
            }
            case "*" -> multiplication(value);
            case "/" -> {
                int n = Integer.parseInt(value);
                if (n == 0) {
                    throw new IllegalArgumentException("Division by zero in [%s]".formatted(operator));
                }
                yield v -> Math.max(1, v / n);
            }
            case "+" -> {
                int n = Integer.parseInt(value);
                yield v -> v + n;
            }
            case "-" -> {
                int n = Integer.parseInt(value);
                yield v -> v - n;
            }
            case "X" -> v -> 0;
            default -> throw new IllegalArgumentException("Unknown operator [%s]".formatted(operator));
        };
    }

    private static IntUnaryOperator multiplication(String expression) {
        String[] parts = expression.split("/");
        return switch (parts.length) {
            case 1 -> {
                int n = Integer.parseInt(parts[0].trim());
                yield v -> Math.max(v, v * n);
            }
            case 2 -> {
                int n = Integer.parseInt(parts[0].trim());
                int m = Integer.parseInt(parts[1].trim());
                if (m == 0) {
                    throw new IllegalArgumentException("Division by zero in [*%s]".formatted(expression));
                }
                yield v -> Math.max(v, v * n / m);
            }
            default -> throw new IllegalArgumentException(
                    "Unsupported operator multiple '/' in [*%s]".formatted(expression));
        };
    }

    public record Modifier(int sortOrder, IntUnaryOperator operator) implements IntUnaryOperator, Comparable<Modifier> {

        public static Modifier from(String operatorString) {
            if (operatorString == null || operatorString.isBlank()) {
                throw new IllegalArgumentException("Empty weight modifier");
            }
            String trimmed = operatorString.trim();
            return new Modifier(calcSortOrder(trimmed), WeightMods.operator(trimmed));
        }

        private static int calcSortOrder(String operatorString) {
            return switch (operatorString.substring(0, 1)) {
                case "=" -> 0;
                case "*" -> 1;
                case "/" -> 2;
                case "+" -> 3;
                case "-" -> 4;
                case "X" -> Integer.MAX_VALUE;
                default -> throw new IllegalArgumentException("Unknown operator [%s]".formatted(operatorString));
            };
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
