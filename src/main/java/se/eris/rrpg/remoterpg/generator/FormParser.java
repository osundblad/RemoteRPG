package se.eris.rrpg.remoterpg.generator;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads a form (see {@link FormFiller}) into its parts: plain text, roll tags {@code $[...]} and expressions
 * {@code ${...}}, with what cannot be read kept as text and said where it is.
 */
final class FormParser {

    /** A tag's table, label and part: {@code vapen#2.effekt}. */
    private static final Pattern HEAD = Pattern.compile(
            "(" + EvaluatableString.TABLE_NAME + ")(?:#(" + EvaluatableString.TABLE_NAME + "))?(?:\\.([^\\s.#]+))?");

    /** A piece of a form. */
    sealed interface Part {
    }

    /** Text written as it is. */
    record Text(String text) implements Part {
    }

    /**
     * A roll tag {@code $[table#label.part parameters]}; label and part are null when it has none, {@code raw} is the
     * tag as it is written, and {@code line} the line of the form it starts on (from 1; 0 for a tag read on its own).
     */
    record Tag(String table, String label, String part, List<String> parameters, String raw, int line)
            implements Part {

        /** The roll the tag shares with the tags of the same table and label. */
        String key() {
            return label == null ? table : table + "#" + label;
        }
    }

    /** An expression {@code ${expression}}, on the line {@code line} of the form (from 1). */
    record Expr(String expression, int line) implements Part {

        /** The expression as it is written in the form. */
        public @NonNull String original() {
            return "${" + expression + '}';
        }
    }

    /** A form's parts, and what could not be read in it, with its line. */
    record Parsed(List<Part> parts, List<String> problems) {
    }

    private FormParser() {
    }

    /** The parts of a form; {@code $$[} and {@code $${} are a literal {@code $[} and <code>${</code>. */
    static @NonNull Parsed parse(String text) {
        List<Part> parts = new ArrayList<>();
        List<String> problems = new ArrayList<>();
        StringBuilder literal = new StringBuilder();
        Lines lines = new Lines(text);
        int i = 0;
        while (i < text.length()) {
            if (text.startsWith("$$[", i) || text.startsWith("$${", i)) {
                literal.append('$').append(text.charAt(i + 2));
                i += 3;
                continue;
            }
            boolean roll = text.startsWith("$[", i);
            if (!roll && !text.startsWith("${", i)) {
                literal.append(text.charAt(i++));
                continue;
            }
            int end = text.indexOf(roll ? ']' : '}', i + 2);
            if (end < 0) {
                problems.add("Line %d: %s is never closed".formatted(lines.of(i), roll ? "$[" : "${"));
                literal.append(text, i, text.length());
                break;
            }
            String raw = text.substring(i, end + 1);
            String inner = text.substring(i + 2, end).strip();
            int line = lines.of(i);
            Part part = roll ? tag(inner, raw, line) : inner.isEmpty() ? null : new Expr(inner, line);
            if (part == null) {
                problems.add("Line %d: %s is not a roll".formatted(line, raw));
                literal.append(raw);
            } else {
                if (!literal.isEmpty()) {
                    parts.add(new Text(literal.toString()));
                    literal.setLength(0);
                }
                parts.add(part);
            }
            i = end + 1;
        }
        if (!literal.isEmpty()) {
            parts.add(new Text(literal.toString()));
        }
        return new Parsed(parts, problems);
    }

    /**
     * The tag of what is between {@code $[} and {@code ]}, stripped, on the line {@code line} of its form; null when it
     * is not a roll.
     */
    static @Nullable Tag tag(String inner, String raw, int line) {
        String[] headAndRest = inner.split("\\s+", 2);
        Matcher head = HEAD.matcher(headAndRest[0]);
        if (!head.matches()) {
            return null;
        }
        List<String> parameters = headAndRest.length < 2 ? List.of() : splitParameters(headAndRest[1]).stream()
                .map(String::strip)
                .filter(p -> !p.isEmpty())
                .toList();
        return new Tag(head.group(1), head.group(2), head.group(3), parameters, raw, line);
    }

    /** Split at the commas that are not inside parentheses or quotes, so {@code x=max($a, $b)} stays whole. */
    static List<String> splitParameters(String text) {
        List<String> parts = new ArrayList<>();
        int depth = 0;
        char quote = 0;
        int start = 0;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (quote != 0) {
                if (c == '\\') {
                    i++;
                } else if (c == quote) {
                    quote = 0;
                }
            } else if (c == '\'' || c == '"') {
                quote = c;
            } else if (c == '(') {
                depth++;
            } else if (c == ')') {
                depth = Math.max(0, depth - 1);
            } else if (c == ',' && depth == 0) {
                parts.add(text.substring(start, i));
                start = i + 1;
            }
        }
        parts.add(text.substring(start));
        return parts;
    }

    /**
     * The line numbers of places in a text, asked for from its start towards its end, as the problems are found: each
     * newline is counted once, rather than from the start for every problem (a long form of broken rolls would
     * otherwise take seconds to read). Package-private, so a test can count how much of the text it reads.
     */
    static final class Lines {
        private final CharSequence text;
        private int counted;
        private int line = 1;

        Lines(CharSequence text) {
            this.text = text;
        }

        /** The line (from 1) that {@code index} is on; never before an index asked for already. */
        int of(int index) {
            for (; counted < index; counted++) {
                if (text.charAt(counted) == '\n') {
                    line++;
                }
            }
            return line;
        }
    }
}
