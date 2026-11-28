package se.eris.rrpg.remoterpg.generator.engine;

import java.util.Arrays;
import java.util.List;
import java.util.function.IntUnaryOperator;
import java.util.regex.Pattern;
import java.util.stream.IntStream;

/**
 * The functions a {@link DiceExpression} calls, given their arguments as numbers: the dice ({@code d}, {@code dN},
 * {@code nd}, {@code ndh}, {@code ndl}) and {@code floor}, {@code ceil}, {@code round}, {@code abs}, {@code min},
 * {@code max} and {@code clamp}. In a branch that is not taken they are checked but roll no dice. {@code text(...)}
 * is not one of them, as its argument is parsed differently.
 */
final class DiceFunctions {

    /** A die written with its sides in the name: {@code d6}, {@code d100}. */
    private static final Pattern DIE = Pattern.compile("d\\d+");

    private final DiceExpression expression;
    private final IntUnaryOperator random;

    /**
     * @param expression the expression that calls them: whether it is in a branch not taken, and its errors
     * @param random     gives a number from 1 to its argument
     */
    DiceFunctions(DiceExpression expression, IntUnaryOperator random) {
        this.expression = expression;
        this.random = random;
    }

    /** The value of the function with these arguments. */
    Object call(String name, List<Double> args) {
        if (DIE.matcher(name).matches()) {
            arguments(name, args, 0);
            return roll(sides(name.substring(1)));
        }
        return switch (name) {
            case "d" -> d(name, args);
            case "nd" -> nd(name, args);
            case "ndh" -> keep(name, args, true);
            case "ndl" -> keep(name, args, false);
            case "floor" -> Math.floor(single(name, args));
            case "ceil" -> Math.ceil(single(name, args));
            case "round" -> (double) Math.round(single(name, args));
            case "abs" -> Math.abs(single(name, args));
            case "min" -> args.stream().mapToDouble(Double::doubleValue).min()
                    .orElseThrow(() -> expression.error("min() needs a value"));
            case "max" -> args.stream().mapToDouble(Double::doubleValue).max()
                    .orElseThrow(() -> expression.error("max() needs a value"));
            case "clamp" -> clamp(name, args);
            default -> throw expression.error("Unknown function '%s'".formatted(name));
        };
    }

    /** {@code count} dice of the sides written in {@code digits}, as players write them ({@code 3d6}): their sum. */
    int dice(int count, String digits) {
        int sides = sides(digits);
        int total = 0;
        for (int i = 0; i < count; i++) {
            total += roll(sides);
        }
        return total;
    }

    /** The sides of a {@code dN()}: more digits than a die may have sides is the error of too many sides. */
    private int sides(String digits) {
        String significant = digits.replaceFirst("^0+(?=.)", "");
        if (significant.length() > String.valueOf(DiceExpression.MAX_SIDES).length()) {
            if (expression.skipping()) {
                return 1;
            }
            throw expression.error("A die needs 1 to %d sides, not %s".formatted(DiceExpression.MAX_SIDES,
                    significant));
        }
        return Integer.parseInt(significant);
    }

    private int d(String name, List<Double> args) {
        arguments(name, args, 1);
        return roll(whole(args.getFirst()));
    }

    private int nd(String name, List<Double> args) {
        arguments(name, args, 2);
        int dice = whole(args.getFirst());
        int sides = whole(args.get(1));
        if (dice > DiceExpression.MAX_DICE) {
            throw expression.error("At most %d dice".formatted(DiceExpression.MAX_DICE));
        }
        int total = 0;
        for (int i = 0; i < dice; i++) {
            total += roll(sides);
        }
        return total;
    }

    /** {@code ndh(used, rolled, sides)} and {@code ndl(...)}: the sum of the highest or lowest of the dice rolled. */
    private int keep(String name, List<Double> args, boolean highest) {
        arguments(name, args, 3);
        int used = whole(args.get(0));
        int rolled = whole(args.get(1));
        int sides = whole(args.get(2));
        if (rolled > DiceExpression.MAX_DICE) {
            throw expression.error("At most %d dice".formatted(DiceExpression.MAX_DICE));
        }
        if (expression.skipping()) {
            return 0;
        }
        if (used < 0 || used > rolled) {
            throw expression.error("%s() uses 0 to %d of the rolled dice, not %d".formatted(name, rolled, used));
        }
        int[] dice = IntStream.generate(() -> roll(sides)).limit(rolled).sorted().toArray();
        int from = highest ? rolled - used : 0;
        int to = highest ? rolled : used;
        if (random instanceof DiceRecord record) {
            for (int i = 0; i < rolled; i++) {
                if (i < from || i >= to) {
                    record.dropped(sides, dice[i]);
                }
            }
        }
        return Arrays.stream(dice, from, to).sum();
    }

    private double clamp(String name, List<Double> args) {
        arguments(name, args, 3);
        double min = args.get(1);
        double max = args.get(2);
        if (min > max) {
            if (expression.skipping()) {
                return args.getFirst();
            }
            throw expression.error("%s() needs a min no larger than its max".formatted(name));
        }
        return Math.clamp(args.getFirst(), min, max);
    }

    private int roll(int sides) {
        if (expression.skipping()) {
            return 1;
        }
        if (sides < 1 || sides > DiceExpression.MAX_SIDES) {
            throw expression.error("A die needs 1 to %d sides, not %d".formatted(DiceExpression.MAX_SIDES, sides));
        }
        return random.applyAsInt(sides);
    }

    private double single(String name, List<Double> args) {
        arguments(name, args, 1);
        return args.getFirst();
    }

    private void arguments(String name, List<Double> args, int count) {
        if (args.size() != count) {
            throw expression.error("%s() takes %d argument%s".formatted(name, count, count == 1 ? "" : "s"));
        }
    }

    private static int whole(double value) {
        return (int) Math.floor(value);
    }
}
