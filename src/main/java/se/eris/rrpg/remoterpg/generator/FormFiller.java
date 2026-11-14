package se.eris.rrpg.remoterpg.generator;

import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.BiFunction;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Fills in a form: text with roll tags in it.
 * <ul>
 *     <li>{@code $[vapen]} or {@code $[vapen.result]} is the result of a roll on table vapen,
 *     {@code $[vapen.effekt]} the values of the roll's attribute effekt, joined with {@code , }.</li>
 *     <li>Parameters follow a space, comma separated: {@code $[vapen race:elf, magic]}.</li>
 *     <li>Every tag of a table shares one roll per fill; {@code $[vapen#2]} is a roll of its own, shared by the tags
 *     with that label. The roll's parameters are those of its first tag that has any.</li>
 *     <li>{@code ${nd(3, 6)}} is an expression, evaluated at every tag.</li>
 *     <li>{@code $$[} and {@code $${} are a literal {@code $[} and <code>${</code>.</li>
 * </ul>
 * Tags that cannot be read are left as they are.
*/
public final class FormFiller {

    public static final String RESULT = "result";

    private static final Pattern HEAD = Pattern.compile(
            "(" + EvaluatableString.TABLE_NAME + ")(?:#(" + EvaluatableString.TABLE_NAME + "))?(?:\\.([^\\s.#]+))?");

    /**
     * A roll on {@code table} with the parameters.
     */
    public record Roll(String table, List<String> parameters) {
    }

    private sealed interface Part {
    }

    private record Text(String text) implements Part {
    }

    private record Tag(String table, String label, String part, List<String> parameters, String raw) implements Part {
        String key() {
            return label == null ? table : table + "#" + label;
        }
    }

    private record Expr(String expression) implements Part {
        public String original() {
            return "${" + expression + '}';
        }
    }

    private record Parsed(List<Part> parts, List<String> problems) {
    }

    private FormFiller() {
    }

    /**
     * The text with its tags filled in. {@code roller} rolls a table, {@code expressions} evaluates an expression;
     * whatever they throw is passed on.
     */
    public static String fill(String form, Function<Roll, RollResult> roller, BiFunction<String, VariableContext, String> expressions) {
        VariableContext context = VariableContext.newInstance();
        Parsed parsed = parse(form);
        Map<String, List<String>> parameters = rollParameters(parsed.parts(), null);
        Map<String, RollResult> rolls = new HashMap<>();

        StringBuilder out;
        int attempted;
        int failed;
        do {
            attempted = 0;
            failed = 0;
            out = new StringBuilder(form.length());
            for (Part part : parsed.parts()) {
                switch (part) {
                    case Text text -> out.append(text.text());
                    case Expr expr -> {
                        try {
                            attempted++;
                            String result = expressions.apply(expr.expression(), context);
                            out.append(result);
                        } catch (VariableNotInContextException notInContext) {
                            failed++;
                            out.append(expr.original());
                        }
                    }
                    case Tag tag -> {
                        RollResult roll = rolls.computeIfAbsent(tag.key(),
                                key -> roller.apply(new Roll(tag.table(), parameters.get(key))));
                        out.append(tag.part() == null || tag.part().equals(RESULT)
                                ? roll.string()
                                : String.join(", ", roll.attributes().get(tag.part())));
                    }
                }
            }
            form = out.toString();
            parsed = parse(form);
        } while (hasFailedExpressions(failed) && madeProgress(attempted, failed));
        // todo warn for circular references

        return form;
    }

    private static boolean hasFailedExpressions(int failed) {
        return failed > 0;
    }

    private static boolean madeProgress(int attempted, int failed) {
        return attempted != failed;
    }

    /**
     * What may be wrong with the form: tags that cannot be read, unknown tables, bad expressions.
     */
    public static List<String> validate(String text, Set<String> tables) {
        Parsed parsed = parse(text);
        List<String> warnings = new ArrayList<>(parsed.problems());
        rollParameters(parsed.parts(), warnings);
        Set<String> unknown = new LinkedHashSet<>();
        ValidatingVariableContext validatingContext = ValidatingVariableContext.newInstance();
        for (Part part : parsed.parts()) {
            if (part instanceof Tag tag && !tables.contains(tag.table())) {
                unknown.add(tag.table());
            } else if (part instanceof Expr(String expression)) {
                try {
                    DiceExpression.evaluate(expression, _ -> 1, validatingContext);
                } catch (RuntimeException ex) {
                    warnings.add("${%s}: %s".formatted(expression, ex.getMessage()));
                }
            }
        }
        unknown.forEach(name -> warnings.add("There is no table called " + name));
        validatingContext.missingVariables().forEach(name -> warnings.add("There is no variable named " + name));
        return warnings;
    }

    /**
     * The parameters of each roll, from its first tag with any; later tags with others are warned about.
     */
    private static Map<String, List<String>> rollParameters(List<Part> parts, List<String> warnings) {
        Map<String, List<String>> parameters = new HashMap<>();
        for (Part part : parts) {
            if (!(part instanceof Tag tag)) {
                continue;
            }
            List<String> first = parameters.get(tag.key());
            if (first == null || first.isEmpty()) {
                parameters.put(tag.key(), tag.parameters());
            } else if (!tag.parameters().isEmpty() && !new LinkedHashSet<>(tag.parameters())
                    .equals(new LinkedHashSet<>(first)) && warnings != null) {
                warnings.add("%s: the roll %s already has the parameters %s"
                        .formatted(tag.raw(), tag.key(), String.join(", ", first)));
            }
        }
        return parameters;
    }

    private static Parsed parse(String text) {
        List<Part> parts = new ArrayList<>();
        List<String> problems = new ArrayList<>();
        StringBuilder literal = new StringBuilder();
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
                problems.add("Line %d: %s is never closed".formatted(lineOf(text, i), roll ? "$[" : "${"));
                literal.append(text, i, text.length());
                break;
            }
            String raw = text.substring(i, end + 1);
            String inner = text.substring(i + 2, end).strip();
            Part part = roll ? tag(inner, raw) : inner.isEmpty() ? null : new Expr(inner);
            if (part == null) {
                problems.add("Line %d: %s is not a roll".formatted(lineOf(text, i), raw));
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

    private static Tag tag(String inner, String raw) {
        String[] headAndRest = inner.split("\\s+", 2);
        Matcher head = HEAD.matcher(headAndRest[0]);
        if (!head.matches()) {
            return null;
        }
        List<String> parameters = headAndRest.length < 2 ? List.of() : Arrays.stream(headAndRest[1].split(","))
                .map(String::strip)
                .filter(p -> !p.isEmpty())
                .toList();
        return new Tag(head.group(1), head.group(2), head.group(3), parameters, raw);
    }

    private static int lineOf(String text, int index) {
        int line = 1;
        for (int i = 0; i < index; i++) {
            if (text.charAt(i) == '\n') {
                line++;
            }
        }
        return line;
    }
}
