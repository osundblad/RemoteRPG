package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.util.ArrayList;
import java.util.List;
import java.util.function.IntUnaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.IntStream;

/**
 * Evaluates the expressions of table entries: numbers, quoted strings, {@code + - * /}, parentheses and the dice
 * functions {@code d(sides)}, {@code d2()} ... {@code d1000()}, {@code nd(n, sides)}, plus {@code floor}, {@code ceil},
 * {@code round}, {@code abs}, {@code min}, {@code max} and {@code clamp(value, min, max)}. The syntax is the JavaScript
 * subset the magic-item tables
 * use, but nothing else is run, so tables written by other game masters are safe to roll on the server.
 * {@code +} with a string joins text, as in JavaScript; whole numbers print without decimals.
 */
public final class DiceExpression {

    static final int MAX_LENGTH = 500;
    static final int MAX_DICE = 1000;
    static final int MAX_SIDES = 1_000_000;

    private final String text;
    private final IntUnaryOperator random;
    private final VariableContext context;
    private int pos;

    private DiceExpression(String text, IntUnaryOperator random, VariableContext context) {
        this.text = text;
        this.random = random;
        this.context = context;
    }

    public static String evaluate(String expression, IntUnaryOperator random) {
        return evaluate(expression, random, VariableContext.newInstance());
    }

    /**
     * @param random gives a number from 1 to its argument
     * @throws IllegalArgumentException when the expression cannot be evaluated
     */
    public static String evaluate(String expression, IntUnaryOperator random, VariableContext context) {
        if (expression == null || expression.isBlank()) {
            throw new IllegalArgumentException("Empty expression");
        }
        if (expression.length() > MAX_LENGTH) {
            throw new IllegalArgumentException("Expression longer than %d characters".formatted(MAX_LENGTH));
        }
        Pattern EXPRESSION = Pattern.compile("^((\\p{Alpha}[\\w]*)=)?(.*)$");
        Matcher matcher = EXPRESSION.matcher(expression);
        if (matcher.matches()) {
            String dice = matcher.group(3);
            DiceExpression diceExpression = new DiceExpression(dice, random, context);
            Object value = diceExpression.sum();
            diceExpression.skipSpace();
            if (diceExpression.pos < dice.length()) {
                throw diceExpression.error("Unexpected '%s'".formatted(expression.charAt(diceExpression.pos)));
            }
            context.put(matcher.group(2), value);
            return format(value);
        }
        return expression;
    }

    private Object sum() {
        Object value = product();
        while (true) {
            if (accept('+')) {
                Object right = product();
                value = value instanceof String || right instanceof String
                        ? format(value) + format(right)
                        : number(value) + number(right);
            } else if (accept('-')) {
                value = number(value) - number(product());
            } else {
                return value;
            }
        }
    }

    private Object product() {
        Object value = unary();
        while (true) {
            if (accept('*')) {
                value = number(value) * number(unary());
            } else if (accept('/')) {
                double divisor = number(unary());
                if (divisor == 0) {
                    throw error("Division by zero");
                }
                value = number(value) / divisor;
            } else {
                return value;
            }
        }
    }

    private Object unary() {
        if (accept('-')) {
            return -number(unary());
        }
        if (accept('+')) {
            return number(unary());
        }
        return primary();
    }

    private Object primary() {
        skipSpace();
        if (pos >= text.length()) {
            throw error("Unexpected end");
        }
        char c = text.charAt(pos);
        if (accept('(')) {
            Object value = sum();
            expect(')');
            return value;
        }
        if (c == '\'' || c == '"') {
            return string(c);
        }
        if (c == '$') {
            pos += 1;
            if (pos >= text.length()) {
                throw error("Variable declaration '%s' without name".formatted(c));
            }
            String variable = identifier();
            return context.get(variable).orElseThrow(() -> new VariableNotInContextException(variable, context));
        }
        if (Character.isDigit(c) || c == '.') {
            return numberLiteral();
        }
        if (Character.isLetter(c)) {
            return call(identifier());
        }
        throw error("Unexpected '%s'".formatted(c));
    }

    private String string(char quote) {
        pos++;
        StringBuilder out = new StringBuilder();
        while (pos < text.length() && text.charAt(pos) != quote) {
            char c = text.charAt(pos++);
            if (c == '\\' && pos < text.length()) {
                c = text.charAt(pos++);
            }
            out.append(c);
        }
        if (pos >= text.length()) {
            throw error("Unterminated string");
        }
        pos++;
        return out.toString();
    }

    private double numberLiteral() {
        int start = pos;
        while (pos < text.length() && (Character.isDigit(text.charAt(pos)) || text.charAt(pos) == '.')) {
            pos++;
        }
        try {
            return Double.parseDouble(text.substring(start, pos));
        } catch (NumberFormatException e) {
            throw error("Bad number '%s'".formatted(text.substring(start, pos)));
        }
    }

    private String identifier() {
        int start = pos;
        while (pos < text.length() && (Character.isLetterOrDigit(text.charAt(pos)) || text.charAt(pos) == '.')) {
            pos++;
        }
        return text.substring(start, pos);
    }

    private Object call(String name) {
        expect('(');
        List<Double> args = new ArrayList<>();
        if (!accept(')')) {
            do {
                args.add(number(sum()));
            } while (accept(','));
            expect(')');
        }
        String function = name.startsWith("Math.") ? name.substring(5) : name;
        if (function.matches("d\\d+")) {
            arguments(name, args, 0);
            return roll(Integer.parseInt(function.substring(1)));
        }
        return switch (function) {
            case "d" -> d(name, args);
            case "nd" -> nd(name, args);
            case "ndh" -> keep(name, args, true);
            case "ndl" -> keep(name, args, false);
            case "floor" -> Math.floor(single(name, args));
            case "ceil" -> Math.ceil(single(name, args));
            case "round" -> (double) Math.round(single(name, args));
            case "abs" -> Math.abs(single(name, args));
            case "min" -> args.stream().mapToDouble(Double::doubleValue).min().orElseThrow(() -> error("min() needs a value"));
            case "max" -> args.stream().mapToDouble(Double::doubleValue).max().orElseThrow(() -> error("max() needs a value"));
            case "clamp" -> clamp(name, args);
            default -> throw error("Unknown function '%s'".formatted(name));
        };
    }

    private int d(String name, List<Double> args) {
        arguments(name, args, 1);
        return roll(whole(args.getFirst()));
    }

    private int nd(String name, List<Double> args) {
        arguments(name, args, 2);
        int dice = whole(args.getFirst());
        int sides = whole(args.get(1));
        if (dice > MAX_DICE) {
            throw error("At most %d dice".formatted(MAX_DICE));
        }
        int total = 0;
        for (int i = 0; i < dice; i++) {
            total += roll(sides);
        }
        return total;
    }

    private int keep(String name, List<Double> args, boolean highest) {
        arguments(name, args, 3);
        int used = whole(args.get(0));
        int rolled = whole(args.get(1));
        int sides = whole(args.get(2));
        if (rolled > MAX_DICE) {
            throw error("At most %d dice".formatted(MAX_DICE));
        }
        if (used < 0 || used > rolled) {
            throw error("%s() uses 0 to %d of the rolled dice, not %d".formatted(name, rolled, used));
        }
        IntStream dice = IntStream.generate(() -> roll(sides)).limit(rolled).sorted();
        return (highest ? dice.skip(rolled - used) : dice.limit(used)).sum();
    }

    private double clamp(String name, List<Double> args) {
        arguments(name, args, 3);
        double min = args.get(1);
        double max = args.get(2);
        if (min > max) {
            throw error("%s() needs a min no larger than its max".formatted(name));
        }
        return Math.clamp(args.getFirst(), min, max);
    }

    private int roll(int sides) {
        if (sides < 1 || sides > MAX_SIDES) {
            throw error("A die needs 1 to %d sides, not %d".formatted(MAX_SIDES, sides));
        }
        return random.applyAsInt(sides);
    }

    private double single(String name, List<Double> args) {
        arguments(name, args, 1);
        return args.getFirst();
    }

    private void arguments(String name, List<Double> args, int count) {
        if (args.size() != count) {
            throw error("%s() takes %d argument%s".formatted(name, count, count == 1 ? "" : "s"));
        }
    }

    private int whole(double value) {
        return (int) Math.floor(value);
    }

    private double number(Object value) {
        if (value instanceof Double d) {
            return d;
        }
        if (value instanceof Integer i) {
            return i;
        }
        try {
            return Double.parseDouble(((String) value).trim());
        } catch (NumberFormatException e) {
            throw error("'%s' is not a number".formatted(value));
        }
    }

    private static String format(Object value) {
        if (value instanceof Double d) {
            if (d == Math.rint(d) && !Double.isInfinite(d) && Math.abs(d) < 1e15) {
                return Long.toString(d.longValue());
            }
            return Double.toString(d);
        }
        if (value instanceof Integer i) {
            return Integer.toString(i);
        }
        return (String) value;
    }

    private boolean accept(char c) {
        skipSpace();
        if (pos < text.length() && text.charAt(pos) == c) {
            pos++;
            return true;
        }
        return false;
    }

    private void expect(char c) {
        if (!accept(c)) {
            throw error("Expected '%s'".formatted(c));
        }
    }

    private void skipSpace() {
        while (pos < text.length() && Character.isWhitespace(text.charAt(pos))) {
            pos++;
        }
    }

    private IllegalArgumentException error(String message) {
        return new IllegalArgumentException("%s in expression [%s]".formatted(message, text));
    }
}
