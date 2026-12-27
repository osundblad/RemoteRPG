package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.function.IntUnaryOperator;
import java.util.function.Supplier;
import java.util.regex.Matcher;

/**
 * Evaluates the expressions of table entries, and the formulas and rolls that use the same language: numbers, quoted
 * strings, {@code + - * /}, parentheses, dice written as players write them ({@code d20}, {@code 3d6}, {@code 1T10}:
 * T is the Swedish way of writing d), with what is done with them ({@code 4d6kh3}, {@code d6!}, {@code d10^},
 * {@code 5d6cs>=6}; see {@link DiceTerm}) and the dice
 * functions {@code d(sides)}, {@code d2()} ... {@code d1000000()} (a die has at most {@link #MAX_SIDES} sides),
 * {@code nd(n, sides)}, {@code ndh(keep, n, sides)} and {@code ndl(keep, n, sides)} (the sum of the highest or lowest
 * {@code keep} of n dice: {@code ndl(2, 4, 6)}), plus {@code floor}, {@code ceil}, {@code round}, {@code abs},
 * {@code min}, {@code max} and {@code clamp(value, min, max)}
 * (see {@link DiceFunctions}). The syntax is the JavaScript subset the magic-item tables use, but nothing else is run,
 * so tables written by other game masters are safe to roll on the server.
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
 * to the variable before it, and the fallback is one operand (a number, text, variable, call or parenthesized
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
     * each such table counting {@link #TABLE_NESTING} levels, so a table that keeps rolling itself inside an expression
     * ends in an error rather than a stack overflow.
     */
    static final int MAX_TOTAL_NESTING = 256;
    /**
     * What a table rolled inside an expression counts as towards {@link #MAX_TOTAL_NESTING}: rolling it takes about as
     * much stack as three levels of parentheses (measured), so tables rolling each other inside expressions end long
     * before a thread's 1 MB stack (the JVM's default on x64 Linux) runs out, even interpreted. Counted as nothing, a
     * table rolling itself inside two parentheses went about 85 tables deep and could overflow it.
     */
    static final int TABLE_NESTING = 4;
    /** The longest text a value may be: as long as the result of a whole roll may be. */
    static final int MAX_TEXT_LENGTH = RollBudget.MAX_RESULT_LENGTH;
    /** How deep the expressions around a table rolled in an expression nest, while that table is rolled. */
    private static final ThreadLocal<Integer> OUTER_NESTING = new ThreadLocal<>();

    private final String text;
    private final DiceFunctions functions;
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
    /**
     * For each level of nesting, whether the operation last worked out there is a test: a comparison ({@code <=},
     * {@code ==}, ...), {@code &&}, {@code ||} or {@code !}. Level 1 is the expression itself, so it says whether the
     * whole expression is a test, whose 1 or 0 is a success or a failure.
     */
    private final boolean[] tests = new boolean[MAX_NESTING + 2];

    private DiceExpression(String text, IntUnaryOperator random, VariableContext context, TableRoller tables) {
        this.text = text;
        this.functions = new DiceFunctions(this, random);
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

    /**
     * An expression read from the middle of a text: its {@code value} as written out, whether that is {@code text}
     * rather than a number, whether the expression is a {@code test} (a comparison, {@code &&}, {@code ||} or
     * {@code !} worked out last, whose 1 or 0 is a success or a failure), and where in the text it {@code end}s.
     */
    public record Part(String value, boolean text, boolean test, int end) {
    }

    /** Where an expression read from the middle of a text {@code end}s, and whether it is a {@code test}. */
    public record Extent(int end, boolean test) {
    }

    /**
     * Reads the expression that starts at {@code from} in {@code text}, as {@link #evaluatePart} does, but only checks
     * it, as a branch not taken is checked: it rolls no dice, and fails only on what is wrong whatever the dice show
     * (not on a division by zero, say).
     *
     * @throws IllegalArgumentException when no expression starts there, or it is wrong
     */
    public static @NonNull Extent checkPart(String text, int from) {
        if (text.length() > MAX_LENGTH) {
            throw new IllegalArgumentException("Expression longer than %d characters".formatted(MAX_LENGTH));
        }
        DiceExpression expression = new DiceExpression(text, _ -> 1, VariableContext.newInstance(), null);
        expression.pos = from;
        expression.skipping++;
        expression.conditional();
        return new Extent(expression.pos, expression.tests[1]);
    }

    /**
     * Only checks an expression {@link #evaluate} would work out, as a branch not taken is checked: it rolls no dice
     * and reads no variable, and fails only on what is wrong whatever they are.
     *
     * @throws IllegalArgumentException when it is wrong
     */
    public static void check(String expression) {
        if (expression.isBlank()) {
            throw new IllegalArgumentException("Empty expression");
        }
        Matcher assignment = EvaluatableString.ASSIGNMENT.matcher(expression);
        int from = assignment.lookingAt() ? assignment.end() : 0;
        int end = checkPart(expression, from).end();
        if (!expression.substring(end).isBlank()) {
            throw new IllegalArgumentException("Unexpected '%s'".formatted(expression.substring(end).strip().charAt(0)));
        }
    }

    /**
     * Evaluates the expression that starts at {@code from} in {@code text}, which ends where the text no longer goes
     * on with it: in {@code d20+1 d6} after {@code d20+1}, and in {@code 1T6+1 sb: +T4} before {@code sb}. Variables
     * and tables cannot be read. What follows is for the caller to read.
     *
     * @param random gives a number from 1 to its argument
     * @throws IllegalArgumentException when no expression starts there, or it cannot be evaluated
     */
    public static @NonNull Part evaluatePart(String text, int from, IntUnaryOperator random) {
        if (text.length() > MAX_LENGTH) {
            throw new IllegalArgumentException("Expression longer than %d characters".formatted(MAX_LENGTH));
        }
        DiceExpression expression = new DiceExpression(text, random, VariableContext.newInstance(), null);
        expression.pos = from;
        Object value = expression.conditional();
        if (value instanceof String written && written.length() > MAX_TEXT_LENGTH) {
            throw tooLong();
        }
        return new Part(format(value), value instanceof String, expression.tests[1], expression.pos);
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
            tests[nesting] = false;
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
        worked(false);
        return chosen ? whenTrue : whenFalse;
    }

    private Object or() {
        Object value = and();
        while (accept("||")) {
            boolean decided = truthy(value);
            Object right = branch(decided, this::and);
            value = bool(decided || truthy(right));
            worked(true);
        }
        return value;
    }

    private Object and() {
        Object value = equality();
        while (accept("&&")) {
            boolean decided = !truthy(value);
            Object right = branch(decided, this::equality);
            value = bool(!decided && truthy(right));
            worked(true);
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
            worked(true);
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
            worked(true);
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

    private static @NonNull IllegalArgumentException tooLong() {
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
            worked(false);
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
            worked(false);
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
            Object value = bool(!truthy(nested(this::unary)));
            worked(true);
            return value;
        }
        if (accept('-')) {
            Object value = -number(nested(this::unary));
            worked(false);
            return value;
        }
        if (accept('+')) {
            Object value = number(nested(this::unary));
            worked(false);
            return value;
        }
        return primary();
    }

    /** Notes whether the operation just worked out at this level is a test. */
    private void worked(boolean test) {
        tests[nesting] = test;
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
            // In parentheses a test is still one: (d20 >= 10).
            worked(tests[nesting + 1]);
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
            return numberOrDice();
        }
        if (Character.isLetter(c)) {
            DiceTerm.Read dice = dice();
            if (dice != null && !nextAt(dice.end(), '(')) {
                pos = dice.end();
                return functions.dice(dice.term());
            }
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

    /**
     * Rolls the table, its expressions nested inside this one's as deep as this one is now, and the table itself
     * {@link #TABLE_NESTING} levels more.
     */
    private String rollNested(String tag) {
        Integer before = OUTER_NESTING.get();
        OUTER_NESTING.set(outerNesting + nesting + TABLE_NESTING);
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

    private @NonNull String string(char quote) {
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

    /**
     * A number, or dice written as players write them: {@code 3d6}, {@code 1T10}, {@code 4d6kh3}. Something else after
     * the number is left for the caller, to fail on as it did before dice could be written so.
     */
    private Object numberOrDice() {
        DiceTerm.Read dice = dice();
        if (dice != null) {
            pos = dice.end();
            return functions.dice(dice.term());
        }
        return numberLiteral();
    }

    /** The dice written here, if what is here is dice (see {@link DiceTerm#read}); null when it is not. */
    private DiceTerm.Read dice() {
        try {
            return DiceTerm.read(text, pos);
        } catch (IllegalArgumentException e) {
            throw error(e.getMessage());
        }
    }

    /** Whether the next character from {@code from}, after any space, is {@code c}; nothing is read. */
    private boolean nextAt(int from, char c) {
        int at = from;
        while (at < text.length() && Character.isWhitespace(text.charAt(at))) {
            at++;
        }
        return at < text.length() && text.charAt(at) == c;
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

    private @NonNull String identifier() {
        int start = pos;
        while (pos < text.length() && (Character.isLetterOrDigit(text.charAt(pos)) || text.charAt(pos) == '_'
                || text.charAt(pos) == '.')) {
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
        return functions.call(name, args);
    }

    /** Whether a branch that is not taken is being parsed: it is checked, but rolls no dice and reads no variable. */
    boolean skipping() {
        return skipping > 0;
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

    /** An error of this expression, which names it. */
    @NonNull IllegalArgumentException error(String message) {
        return new IllegalArgumentException("%s in expression [%s]".formatted(message, text));
    }
}
