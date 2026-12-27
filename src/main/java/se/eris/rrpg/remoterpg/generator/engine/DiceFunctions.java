package se.eris.rrpg.remoterpg.generator.engine;

import java.util.List;
import java.util.function.IntUnaryOperator;
import java.util.regex.Pattern;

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
            return dice(DiceTerm.of(1, sides(name.substring(1))));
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

    /**
     * Rolls dice, as written ({@code 3d6}, {@code 4d6kh3}) or for a function, and tells a {@link DiceRecord} what came
     * of them. In a branch not taken it rolls nothing, but refuses too many written dice still.
     *
     * @return the dice added up, or how many succeeded when they are counted
     */
    int dice(DiceTerm term) {
        if (term.count() > DiceExpression.MAX_DICE) {
            throw expression.error("At most %d dice".formatted(DiceExpression.MAX_DICE));
        }
        if (expression.skipping()) {
            return term.count();
        }
        if (term.count() > 0 && (term.sides() < 1 || term.sides() > DiceExpression.MAX_SIDES)) {
            throw expression.error("A die needs 1 to %d sides, not %d".formatted(DiceExpression.MAX_SIDES,
                    term.sides()));
        }
        DiceTerm.Rolled rolled = term.roll(random);
        if (random instanceof DiceRecord record) {
            record.rolled(rolled);
        }
        return rolled.value();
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
        return dice(DiceTerm.of(1, whole(args.getFirst())));
    }

    private int nd(String name, List<Double> args) {
        arguments(name, args, 2);
        if (expression.skipping()) {
            return 0; // how many may depend on what is not read
        }
        return dice(DiceTerm.of(whole(args.getFirst()), whole(args.get(1))));
    }

    /**
     * {@code ndh(used, rolled, sides)} and {@code ndl(...)}: the sum of the highest or lowest of the dice rolled, as
     * {@code 4d6kh3} and {@code 4d6kl3} are.
     */
    private int keep(String name, List<Double> args, boolean highest) {
        arguments(name, args, 3);
        int used = whole(args.get(0));
        int rolled = whole(args.get(1));
        int sides = whole(args.get(2));
        if (expression.skipping()) {
            return 0; // how many may depend on what is not read
        }
        if (rolled > DiceExpression.MAX_DICE) {
            throw expression.error("At most %d dice".formatted(DiceExpression.MAX_DICE));
        }
        if (used < 0 || used > rolled) {
            throw expression.error("%s() uses 0 to %d of the rolled dice, not %d".formatted(name, rolled, used));
        }
        return dice(new DiceTerm(rolled, sides, DiceTerm.Explosion.NONE, new DiceTerm.Keep(highest, false, used),
                null));
    }

    private double clamp(String name, List<Double> args) {
        arguments(name, args, 3);
        double min = args.get(1);
        double max = args.get(2);
        if (!(min <= max)) { // nor when one is not a number, as of what is not read
            if (expression.skipping()) {
                return args.getFirst();
            }
            throw expression.error("%s() needs a min no larger than its max".formatted(name));
        }
        return Math.clamp(args.getFirst(), min, max);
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
