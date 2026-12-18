package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The {@code $} parts of an entry's result text and attribute values:
 * <ul>
 *     <li>{@code $1}, {@code $2} ... the value of the entry's 1st, 2nd ... expression (digits only, so {@code $1m}
 *     is the value followed by m). A reference without an expression is left as it is.</li>
 *     <li>{@code ${expression}} is evaluated with the roll's variables, e.g. {@code ${floor($value/10)}};
 *     {@code $1} inside it is the expression value.</li>
 *     <li>{@code $[table]} rolls the table (in a result; in an attribute value it stays as it is).</li>
 *     <li>{@code $$} is a literal {@code $}. Anything else, brackets too, is plain text.</li>
 * </ul>
 */
public final class ResultTemplate {

    private static final Pattern REF = Pattern.compile("\\$(\\d+)");
    private static final Pattern TABLE = Pattern.compile(EvaluatableString.TABLE_NAME);

    private ResultTemplate() {
    }

    /** A part of a template: literal text, a reference to the n:th expression, an inline expression or a roll. */
    public sealed interface Part {
    }

    public record Text(String text) implements Part {
    }

    public record Ref(int n) implements Part {
    }

    public record Inline(String expression) implements Part {
    }

    public record Roll(String table) implements Part {

        /** As it is written: {@code $[table]}. */
        public @NonNull String written() {
            return "$[" + table + "]";
        }
    }

    /**
     * @throws IllegalArgumentException when a {@code ${} or {@code $[} is never closed, {@code $[...]} does not hold a
     *                                  table name, or a {@code $n} is too large a number
     */
    public static List<Part> parse(String text) {
        List<Part> parts = new ArrayList<>();
        StringBuilder literal = new StringBuilder();
        int i = 0;
        while (i < text.length()) {
            char c = text.charAt(i);
            if (c != '$' || i + 1 >= text.length()) {
                literal.append(c);
                i++;
                continue;
            }
            char next = text.charAt(i + 1);
            if (next == '$') {
                literal.append('$');
                i += 2;
            } else if (Character.isDigit(next)) {
                int end = i + 1;
                while (end < text.length() && Character.isDigit(text.charAt(end))) {
                    end++;
                }
                flush(literal, parts);
                parts.add(new Ref(refNumber(text.substring(i + 1, end))));
                i = end;
            } else if (next == '[' || next == '{') {
                char close = next == '[' ? ']' : '}';
                int end = text.indexOf(close, i + 2);
                if (end < 0) {
                    throw new IllegalArgumentException("$%s is never closed in [%s]".formatted(next, text));
                }
                String inner = text.substring(i + 2, end).strip();
                if (next == '[' && !TABLE.matcher(inner).matches()) {
                    throw new IllegalArgumentException(
                            "$[%s] must hold a table name (letters, digits, _)".formatted(inner));
                }
                flush(literal, parts);
                parts.add(next == '[' ? new Roll(inner) : new Inline(inner));
                i = end + 1;
            } else {
                literal.append(c);
                i++;
            }
        }
        flush(literal, parts);
        return parts;
    }

    private static void flush(StringBuilder literal, List<Part> parts) {
        if (!literal.isEmpty()) {
            parts.add(new Text(literal.toString()));
            literal.setLength(0);
        }
    }

    /**
     * The parts with their references and inline expressions filled in: only {@link Text} and {@link Roll} are left.
     * Fails, as {@link RollBudget#checkLength} does, before the text would grow too long, counting every piece of the
     * text, so a row of many long {@code ${...}} stops at the first that makes it too long.
     */
    public static List<Part> fill(List<Part> parts, List<String> values, Evaluator evaluator,
                                  VariableContext variables, RollBudget budget, String tableName) {
        List<Part> filled = new ArrayList<>(parts.size());
        StringBuilder text = new StringBuilder();
        long length = 0;
        for (Part part : parts) {
            String piece = switch (part) {
                case Text(String literal) -> literal;
                case Ref(int n) -> ref(n, values, "$" + n);
                // a VariableNotInContextException is passed on: a form waits for the variable and rolls again
                case Inline(String expression) -> evaluate(expression, values, evaluator, variables);
                case Roll roll -> {
                    flush(text, filled);
                    filled.add(roll);
                    yield null;
                }
            };
            if (piece != null) {
                length += piece.length();
                budget.checkLength(tableName, length);
                text.append(piece);
            }
        }
        flush(text, filled);
        return filled;
    }

    /**
     * The value of an expression of an entry, in which {@code $1} is the value of the entry's first expression. A
     * value is always written as a value (a number or quoted text), even one starting with {@code $}; a reference
     * without an expression stays as it is written.
     */
    static String evaluate(String expression, List<String> values, Evaluator evaluator, VariableContext variables) {
        return evaluator.evalExpression(replaceRefs(expression,
                n -> n >= 1 && n <= values.size() ? literal(values.get(n - 1)) : "$" + n), variables);
    }

    /**
     * The text with its references and inline expressions filled in; a {@code $[table]} stays as it is written. Fails,
     * as {@link RollBudget#checkLength} does, before the text would grow too long.
     */
    public static @NonNull String apply(String text, List<String> values, Evaluator evaluator,
                                        VariableContext variables, RollBudget budget, String tableName) {
        StringBuilder out = new StringBuilder(text.length());
        for (Part part : fill(parse(text), values, evaluator, variables, budget, tableName)) {
            String piece = part instanceof Roll roll ? roll.written() : ((Text) part).text();
            budget.checkLength(tableName, (long) out.length() + piece.length());
            out.append(piece);
        }
        return out.toString();
    }

    /** {@code $n} in an inline expression replaced by {@code value(n)}. */
    public static String replaceRefs(String expression, Function<Integer, String> value) {
        Matcher matcher = REF.matcher(expression);
        return matcher.replaceAll(m -> Matcher.quoteReplacement(value.apply(refNumber(m.group(1)))));
    }

    /** The expression numbers referred to, both as {@code $n} and inside inline expressions. */
    public static List<Integer> refs(String text) {
        List<Integer> refs = new ArrayList<>();
        for (Part part : parse(text)) {
            if (part instanceof Ref(int n)) {
                refs.add(n);
            } else if (part instanceof Inline(String expression)) {
                refs.addAll(refsOf(expression));
            }
        }
        return refs;
    }

    /** The expression numbers an expression refers to as {@code $n}. */
    public static @NonNull List<Integer> refsOf(String expression) {
        return REF.matcher(expression).results().map(m -> refNumber(m.group(1))).toList();
    }

    /**
     * The number of the expression {@code $digits} refers to.
     *
     * @throws IllegalArgumentException when it is too large a number to be one
     */
    private static int refNumber(String digits) {
        try {
            return Integer.parseInt(digits);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("$%s is too large a number for an expression of the row"
                    .formatted(digits), e);
        }
    }

    /** A value as it is written in an expression: numbers as they are, anything else quoted. */
    private static String literal(String value) {
        if (value.matches("-?\\d+(\\.\\d+)?")) {
            return value;
        }
        return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    private static String ref(int n, List<String> values, String original) {
        return n >= 1 && n <= values.size() ? values.get(n - 1) : original;
    }
}
