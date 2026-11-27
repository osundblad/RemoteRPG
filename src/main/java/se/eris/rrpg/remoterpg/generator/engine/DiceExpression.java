package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.function.IntUnaryOperator;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.stream.IntStream;

/**
 * Evaluates the expressions of table entries: numbers, quoted strings, {@code + - * /}, parentheses and the dice
 * functions {@code d(sides)}, {@code d2()} ... {@code d1000()}, {@code nd(n, sides)}, plus {@code floor}, {@code ceil},
 * {@code round}, {@code abs}, {@code min}, {@code max} and {@code clamp(value, min, max)}. The syntax is the JavaScript
 * subset the magic-item tables
 * use, but nothing else is run, so tables written by other game masters are safe to roll on the server.
 * {@code +} with a string joins text, as in JavaScript; whole numbers print without decimals. A text may be at most
 * {@link #MAX_TEXT_LENGTH} characters, so a variable that keeps doubling itself ({@code a=$a+$a}) fails instead of
 * filling the server's memory.
 * <p>
 * Conditions: {@code cond ? a : b} (chained for else-if: {@code $v <= 5 ? '' : $v <= 10 ? 'd4' : 'd6'}),
 * {@code == != < <= > >=}, {@code && || !}, with JavaScript's precedence. Comparisons give 1 or 0; {@code ==} and
 * {@code !=} compare text when either side is a string. A value is true unless it is 0, empty or "0". Only the chosen
 * branch (and the deciding side of {@code &&} / {@code ||}) is evaluated: dice in the other are not rolled and its
 * variables need not exist.
 * <p>
 * {@code $name ?? fallback} is the variable, or the fallback when it is not set: {@code $ras ?? 'Människa'}. It binds
 * to the variable before it, and the fallback is one operand (a number, text, variable, call or parenthesised
 * expression), so {@code $a ?? $b ?? 0} chains. The fallback is only evaluated when it is used. A variable read with a
 * fallback is not waited for: what is not set yet takes the fallback.
 * <p>
 * Where a {@link TableRoller} is given, {@code $[table params]} rolls a table as in forms, e.g.
 * {@code $[skadebonus value=$STY+$STO]}; a result that is a number is a number. Inside {@code text(...)} a roll's
 * result stays text, as it is written, and the value is text: {@code text($[skadebonus value=$STY+$STO])} keeps a
 * modifier's sign ({@code +1}, not {@code 1}).
 */
public final class DiceExpression {

    /**
     * Rolls the table of a {@code $[...]} in an expression.
     */
    @FunctionalInterface
    public interface TableRoller {

        /**
         * @param tag       what is between {@code $[} and {@code ]}: the table, maybe a part and parameters
         * @param variables the expression's variables
         * @return the roll's result
         */
        String roll(String tag, VariableContext variables);
    }

    static final int MAX_LENGTH = 500;
    static final int MAX_DICE = 1000;
    static final int MAX_SIDES = 1_000_000;
    /** The deepest an expression may nest parentheses, signs, conditions and calls inside each other. */
    static final int MAX_NESTING = 64;
    /**
     * The deepest the expressions of tables rolled inside expressions ({@code ${... $[table] ...}}) may nest in all,
     * so a table that keeps rolling itself inside nested parentheses ends in an error rather than a stack overflow.
     */
    static final int MAX_TOTAL_NESTING = 256;
    /** The longest text a value may be: as long as the result of a whole roll may be. */
    static final int MAX_TEXT_LENGTH = RollBudget.MAX_RESULT_LENGTH;
    /** How deep the expressions around a table rolled in an expression nest, while that table is rolled. */
    private static final ThreadLocal<Integer> OUTER_NESTING = new ThreadLocal<>();

    private final String text;
    private final IntUnaryOperator random;
    private final VariableContext context;
    private final TableRoller tables;
    private int pos;
    /** Above 0 while parsing a branch that is not taken: it is checked, but rolls no dice and reads no variable. */
    private int skipping;
    /** Above 0 while parsing the argument of {@code text(...)}: a table's result stays text. */
    private int keepingText;
    /** How deep the parser is in this expression: parentheses, signs, conditions and calls. */
    private int nesting;
    /** How deep the expressions around this one nest, when it belongs to a table rolled inside one; else 0. */
    private final int outerNesting;

    private DiceExpression(String text, IntUnaryOperator random, VariableContext context, TableRoller tables) {
        this.text = text;
        this.random = random;
        this.context = context;
        this.tables = tables;
        Integer outer = OUTER_NESTING.get();
        this.outerNesting = outer == null ? 0 : outer;
    }

    public static String evaluate(String expression, IntUnaryOperator random) {
        return evaluate(expression, random, VariableContext.newInstance());
    }

    /**
     * @param random gives a number from 1 to its argument
     * @throws IllegalArgumentException when the expression cannot be evaluated
     */
    public static String evaluate(String expression, IntUnaryOperator random, VariableContext context) {
        return evaluate(expression, random, context, null);
    }

    /**
     * @param random gives a number from 1 to its argument
     * @param tables rolls the tables of {@code $[...]}; null: they are an error
     * @throws IllegalArgumentException when the expression cannot be evaluated
     */
    public static String evaluate(String expression, IntUnaryOperator random, VariableContext context,
                                  TableRoller tables) {
        if (expression == null || expression.isBlank()) {
            throw new IllegalArgumentException("Empty expression");
        }
        if (expression.length() > MAX_LENGTH) {
            throw new IllegalArgumentException("Expression longer than %d characters".formatted(MAX_LENGTH));
        }
        // The expression may assign its value to a variable first (see EvaluatableString.ASSIGNMENT).
        Matcher assignment = EvaluatableString.ASSIGNMENT.matcher(expression);
        boolean assigns = assignment.lookingAt();
        String dice = assigns ? expression.substring(assignment.end()) : expression;
        DiceExpression diceExpression = new DiceExpression(dice, random, context, tables);
        Object value = diceExpression.conditional();
        diceExpression.skipSpace();
        if (diceExpression.pos < dice.length()) {
            throw diceExpression.error("Unexpected '%s'".formatted(dice.charAt(diceExpression.pos)));
        }
        if (value instanceof String text && text.length() > MAX_TEXT_LENGTH) {
            throw tooLong();
        }
        if (assigns) {
            context.put(assignment.group(1), value);
        }
        return format(value);
    }

    private Object conditional() {
        return nested(this::unnestedConditional);
    }

    /**
     * Parses one level deeper; fails when that is deeper than {@link #MAX_NESTING}, or than
     * {@link #MAX_TOTAL_NESTING} with the expressions around it, rather than run out of stack.
     */
    private Object nested(Supplier<Object> parser) {
        nesting++;
        try {
            if (nesting > MAX_NESTING || outerNesting + nesting > MAX_TOTAL_NESTING) {
                throw error("Nested too deep");
            }
            return parser.get();
        } finally {
            nesting--;
        }
    }

    private Object unnestedConditional() {
        Object condition = or();
        skipSpace();
        if (text.startsWith("??", pos)) {
            throw error("?? follows a variable: $name ?? fallback");
        }
        if (!accept('?')) {
            return condition;
        }
        boolean chosen = truthy(condition);
        Object whenTrue = branch(!chosen, this::conditional);
        expect(':');
        Object whenFalse = branch(chosen, this::conditional);
        return chosen ? whenTrue : whenFalse;
    }

    private Object or() {
        Object value = and();
        while (accept("||")) {
            boolean decided = truthy(value);
            Object right = branch(decided, this::and);
            value = bool(decided || truthy(right));
        }
        return value;
    }

    private Object and() {
        Object value = equality();
        while (accept("&&")) {
            boolean decided = !truthy(value);
            Object right = branch(decided, this::equality);
            value = bool(!decided && truthy(right));
        }
        return value;
    }

    private Object equality() {
        Object value = relational();
        while (true) {
            if (accept("==")) {
                value = bool(same(value, relational()));
            } else if (accept("!=")) {
                value = bool(!same(value, relational()));
            } else {
                return value;
            }
        }
    }

    private Object relational() {
        Object value = sum();
        while (true) {
            if (accept("<=")) {
                value = bool(number(value) <= number(sum()));
            } else if (accept(">=")) {
                value = bool(number(value) >= number(sum()));
            } else if (accept("<")) {
                value = bool(number(value) < number(sum()));
            } else if (accept(">")) {
                value = bool(number(value) > number(sum()));
            } else {
                return value;
            }
        }
    }

    /** Parses with {@code skip}: a branch not taken is checked but has no effect. */
    private Object branch(boolean skip, Supplier<Object> parser) {
        if (skip) {
            skipping++;
        }
        try {
            return parser.get();
        } finally {
            if (skip) {
                skipping--;
            }
        }
    }

    /** Joins two texts; fails rather than make one longer than {@link #MAX_TEXT_LENGTH}. */
    private static String join(String left, String right) {
        if ((long) left.length() + right.length() > MAX_TEXT_LENGTH) {
            throw tooLong();
        }
        return left + right;
    }

    private static IllegalArgumentException tooLong() {
        return new IllegalArgumentException("Text longer than %d characters".formatted(MAX_TEXT_LENGTH));
    }

    private static double bool(boolean value) {
        return value ? 1.0 : 0.0;
    }

    private static boolean truthy(Object value) {
        if (value instanceof String s) {
            return truthy(s);
        }
        return value instanceof Number n && n.doubleValue() != 0;
    }

    /**
     * Whether a value written out is true, as in an expression: anything but empty and "0" (a number 0 is written
     * "0"). The same text is true everywhere, so "0.0", "00" or " 0" is true as a value of a variable is.
     */
    public static boolean truthy(String value) {
        return !value.isEmpty() && !value.equals("0");
    }

    private boolean same(Object left, Object right) {
        if (left instanceof String || right instanceof String) {
            return format(left).equals(format(right));
        }
        return number(left) == number(right);
    }

    private Object sum() {
        Object value = product();
        while (true) {
            if (accept('+')) {
                Object right = product();
                value = value instanceof String || right instanceof String
                        ? join(format(value), format(right))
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
                if (divisor == 0 && skipping == 0) {
                    throw error("Division by zero");
                }
                value = number(value) / divisor;
            } else {
                return value;
            }
        }
    }

    /**
     * The variable after its {@code ??}: its value when it is set, else the fallback (one operand). The fallback is
     * always read, so a mistake in it shows, but only worked out when it is used.
     */
    private Object orFallback(String variable) {
        if (skipping > 0) {
            branch(true, this::unary);
            return 0.0;
        }
        Optional<Object> value = context.find(variable);
        if (value.isPresent()) {
            branch(true, this::unary);
            return value.get();
        }
        return unary();
    }

    private Object unary() {
        if (accept('!')) {
            return bool(!truthy(nested(this::unary)));
        }
        if (accept('-')) {
            return -number(nested(this::unary));
        }
        if (accept('+')) {
            return number(nested(this::unary));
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
            Object value = conditional();
            expect(')');
            return value;
        }
        if (c == '\'' || c == '"') {
            return string(c);
        }
        if (c == '$' && pos + 1 < text.length() && text.charAt(pos + 1) == '[') {
            return table();
        }
        if (c == '$') {
            pos += 1;
            if (pos >= text.length()) {
                throw error("Variable declaration '%s' without name".formatted(c));
            }
            String variable = identifier();
            if (variable.isEmpty()) {
                throw error("$ needs a variable name");
            }
            if (accept("??")) {
                return orFallback(variable);
            }
            if (skipping > 0) {
                // still read, so validation sees the name, but a branch not taken needs no value
                return context.get(variable).orElse(0.0);
            }
            return context.get(variable).orElseThrow(() -> new VariableNotInContextException(variable));
        }
        if (Character.isDigit(c) || c == '.') {
            return numberLiteral();
        }
        if (Character.isLetter(c)) {
            return call(identifier());
        }
        throw error("Unexpected '%s'".formatted(c));
    }

    /** {@code $[...]}: the roll of a table; a number when its result is one, unless inside {@code text(...)}. */
    private Object table() {
        int end = text.indexOf(']', pos + 2);
        if (end < 0) {
            throw error("$[ is never closed");
        }
        String tag = text.substring(pos + 2, end).strip();
        pos = end + 1;
        if (tag.isEmpty()) {
            throw error("$[] names no table");
        }
        if (tables == null) {
            throw error("Tables cannot be rolled here");
        }
        if (skipping > 0) {
            return 0.0;
        }
        String result = rollNested(tag);
        if (keepingText > 0) {
            return result;
        }
        try {
            return Double.parseDouble(result.strip());
        } catch (NumberFormatException e) {
            return result;
        }
    }

    /** Rolls the table, its expressions nested inside this one's as deep as this one is now. */
    private String rollNested(String tag) {
        Integer before = OUTER_NESTING.get();
        OUTER_NESTING.set(outerNesting + nesting);
        try {
            return tables.roll(tag, context);
        } finally {
            if (before == null) {
                OUTER_NESTING.remove();
            } else {
                OUTER_NESTING.set(before);
            }
        }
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

    /**
     * {@code text(value)}: the value as text. Not a function like the others, whose arguments are numbers: the tables
     * rolled in its argument give their results as they are written, so {@code text($[t])} is {@code +1} when the
     * table says {@code +1}.
     */
    private String text(String name) {
        expect('(');
        if (accept(')')) {
            throw error("%s() takes 1 argument".formatted(name));
        }
        Object value;
        keepingText++;
        try {
            value = conditional();
        } finally {
            keepingText--;
        }
        if (accept(',')) {
            throw error("%s() takes 1 argument".formatted(name));
        }
        expect(')');
        return format(value);
    }

    private String identifier() {
        int start = pos;
        while (pos < text.length()
                && (Character.isLetterOrDigit(text.charAt(pos)) || text.charAt(pos) == '_' || text.charAt(pos) == '.')) {
            pos++;
        }
        return text.substring(start, pos);
    }

    private Object call(String name) {
        if (name.equals("text")) {
            return text(name);
        }
        expect('(');
        List<Double> args = new ArrayList<>();
        if (!accept(')')) {
            do {
                args.add(number(conditional()));
            } while (accept(','));
            expect(')');
        }
        String function = name;
        if (function.matches("d\\d+")) {
            arguments(name, args, 0);
            return roll(sides(function.substring(1)));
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

    /** The sides of a {@code dN()}: more digits than a die may have sides is the error of too many sides. */
    private int sides(String digits) {
        String significant = digits.replaceFirst("^0+(?=.)", "");
        if (significant.length() > String.valueOf(MAX_SIDES).length()) {
            if (skipping > 0) {
                return 1;
            }
            throw error("A die needs 1 to %d sides, not %s".formatted(MAX_SIDES, significant));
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
        if (skipping > 0) {
            return 0;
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
            if (skipping > 0) {
                return args.getFirst();
            }
            throw error("%s() needs a min no larger than its max".formatted(name));
        }
        return Math.clamp(args.getFirst(), min, max);
    }

    private int roll(int sides) {
        if (skipping > 0) {
            return 1;
        }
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
        if (skipping > 0 && !(value instanceof Number)) {
            try {
                return Double.parseDouble(((String) value).trim());
            } catch (NumberFormatException e) {
                return 0;
            }
        }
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

    /** Accepts a two-character operator such as {@code <=}. */
    private boolean accept(String operator) {
        skipSpace();
        if (text.startsWith(operator, pos)) {
            pos += operator.length();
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
