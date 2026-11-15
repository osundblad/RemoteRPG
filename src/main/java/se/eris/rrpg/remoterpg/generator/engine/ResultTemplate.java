package se.eris.rrpg.remoterpg.generator.engine;

import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Fills in the {@code $} parts of an entry's result text and attribute values:
 * <ul>
 *     <li>{@code $1}, {@code $2} ... the value of the entry's 1st, 2nd ... expression (digits only, so {@code $1m}
 *     is the value followed by m). A reference without an expression is left as it is.</li>
 *     <li>{@code ${expression}} is evaluated with the roll's variables, e.g. {@code ${floor($value/10)}};
 *     {@code $1} inside it is the expression value.</li>
 *     <li>{@code $[table]} rolls the table, like forms do; {@code [table]} is the old way to write it and still
 *     works.</li>
 *     <li>{@code $$} is a literal {@code $}.</li>
 *     <li>{@code ${1}} is the old way to write {@code $1} and still works.</li>
 * </ul>
 */
public final class ResultTemplate {

    private static final Pattern DIGITS = Pattern.compile("\\d+");
    private static final Pattern REF = Pattern.compile("\\$(\\d+)");

    private ResultTemplate() {
    }

    /** A part of a template: literal text, a reference to the n:th expression or an inline expression. */
    public sealed interface Part {
    }

    public record Text(String text) implements Part {
    }

    public record Ref(int n) implements Part {
    }

    public record Inline(String expression) implements Part {
    }

    /**
     * @throws IllegalArgumentException when a {@code ${} is never closed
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
                parts.add(new Ref(Integer.parseInt(text.substring(i + 1, end))));
                i = end;
            } else if (next == '[') {
                // $[table]: the $ only marks the roll, the [table] is rolled by EvaluatableString
                i++;
            } else if (next == '{') {
                int end = text.indexOf('}', i + 2);
                if (end < 0) {
                    throw new IllegalArgumentException("${ is never closed in [%s]".formatted(text));
                }
                String inner = text.substring(i + 2, end).strip();
                flush(literal, parts);
                parts.add(DIGITS.matcher(inner).matches() ? new Ref(Integer.parseInt(inner)) : new Inline(inner));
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

    /** The text with its references and inline expressions filled in. */
    public static String apply(String text, List<String> values, Evaluator evaluator, VariableContext variables) {
        StringBuilder out = new StringBuilder(text.length());
        for (Part part : parse(text)) {
            switch (part) {
                case Text(String literal) -> out.append(literal);
                case Ref(int n) -> out.append(ref(n, values, "$" + n));
                case Inline(String expression) -> {
                    String filled = replaceRefs(expression, n -> literal(ref(n, values, "$" + n)));
                    try {
                        out.append(evaluator.evalExpression(Expression.from(filled), variables));
                    } catch (VariableNotInContextException e) {
                        throw new IllegalArgumentException("${%s}: %s".formatted(expression, e.getMessage()), e);
                    }
                }
            }
        }
        return out.toString();
    }

    /** {@code $n} in an inline expression replaced by {@code value(n)}. */
    public static String replaceRefs(String expression, Function<Integer, String> value) {
        Matcher matcher = REF.matcher(expression);
        return matcher.replaceAll(m -> Matcher.quoteReplacement(value.apply(Integer.parseInt(m.group(1)))));
    }

    /** The expression numbers referred to, both as {@code $n} and inside inline expressions. */
    public static List<Integer> refs(String text) {
        List<Integer> refs = new ArrayList<>();
        for (Part part : parse(text)) {
            if (part instanceof Ref(int n)) {
                refs.add(n);
            } else if (part instanceof Inline(String expression)) {
                REF.matcher(expression).results().forEach(m -> refs.add(Integer.parseInt(m.group(1))));
            }
        }
        return refs;
    }

    /** A value as it is written in an expression: numbers as they are, anything else quoted. */
    private static String literal(String value) {
        if (value.startsWith("$") || value.matches("-?\\d+(\\.\\d+)?")) {
            return value;
        }
        return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    private static String ref(int n,List<String> values, String original) {
        return n >= 1 && n <= values.size() ? values.get(n - 1) : original;
    }
}
