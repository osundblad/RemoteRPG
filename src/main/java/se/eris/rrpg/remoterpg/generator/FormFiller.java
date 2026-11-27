package se.eris.rrpg.remoterpg.generator;

import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;
import se.eris.rrpg.remoterpg.generator.engine.Evaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollBudget;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.RollResult;
import se.eris.rrpg.remoterpg.generator.engine.VariableNotInContextException;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.BiFunction;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Fills in a form: text with roll tags in it.
 * <ul>
 *     <li>{@code $[vapen]} or {@code $[vapen.result]} is the result of a roll on table vapen,
 *     {@code $[vapen.effekt]} the values of the roll's attribute effekt, joined with {@code , }.</li>
 *     <li>Parameters follow a space, comma separated: {@code $[vapen race:elf, magic]}. A parameter
 *     {@code name=expression} sets the variable {@code $name} for the roll instead, e.g.
 *     {@code $[skadebonus value=$sto+$sty]}; commas inside parentheses or quotes do not split.</li>
 *     <li>A table rolled from the form reads the form's variables ({@code ${sto=nd(3,6)}} makes {@code $sto}); what it
 *     sets itself stays in that roll. A roll that needs a variable not set yet waits for it, like an expression.</li>
 *     <li>Every tag of a table shares one roll per fill; {@code $[vapen#2]} is a roll of its own, shared by the tags
 *     with that label. The roll's parameters are those of its first tag that has any.</li>
 *     <li>{@code ${nd(3, 6)}} is an expression, evaluated at every tag.</li>
 *     <li>{@code $$[} and {@code $${} are a literal {@code $[} and <code>${</code>.</li>
 * </ul>
 * Tags that cannot be read are left as they are.
*/
public final class FormFiller {

    public static final String RESULT = "result";
    /**
     * The longest a filled-in form may be. A form of a few tags may still roll long results many times, for example the
     * same tag again and again, which rolls once and is written each time.
     */
    public static final int MAX_OUTPUT_LENGTH = 1_000_000;

    /** {@code name=expression} among a tag's parameters: group 1 is the name, group 2 the expression. */
    private static final Pattern ASSIGNMENT =
            Pattern.compile(EvaluatableString.ASSIGNMENT.pattern() + "\\s*(.+)", Pattern.DOTALL);

    private static final Pattern HEAD = Pattern.compile(
            "(" + EvaluatableString.TABLE_NAME + ")(?:#(" + EvaluatableString.TABLE_NAME + "))?(?:\\.([^\\s.#]+))?");

    /**
     * A roll on {@code table} with the parameters (without the {@code name=expression} ones, which are variables).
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
     * The text with its tags filled in by rolls on {@code tables}, as a request fills a form in: every roll and
     * expression draws on {@code output}, so the request's time limit stops the filling while it runs, however many
     * passes the expressions that wait for each other take.
     */
    public static String fill(String form, List<Table> tables, Evaluator evaluator, RollBudget.Output output) {
        Evaluator timed = output.timed(evaluator);
        return fill(form,
                (roll, variables) -> TableEvaluation.fromTables(
                        RollContext.of(timed, Parameters.from(roll.parameters()), variables, output), tables)
                        .roll(roll.table()),
                timed::evalExpression);
    }

    /**
     * The text with its tags filled in. {@code roller} rolls a table with the variables it may read,
     * {@code expressions} evaluates an expression; whatever they throw is passed on, except a missing variable, which
     * leaves the tag as it is until the variable is set. Each pass calls them for every part still waiting, so they are
     * where a time limit is checked (see {@link RollBudget.Output#timed}).
     */
    public static String fill(String form, BiFunction<Roll, VariableContext, RollResult> roller,
                              BiFunction<String, VariableContext, String> expressions) {
        VariableContext context = VariableContext.newInstance();
        List<Part> parts = parse(form).parts();
        Map<String, List<String>> parameters = rollParameters(parts, null);
        Map<String, RollResult> rolls = new HashMap<>();

        // Pass after pass, as long as some part waits for a variable that an earlier pass set. A part that is filled in
        // becomes plain text, never read again as a form: a table result holding a tag, or the "$[" of an escaped "$$[",
        // stays as it is, and a result that holds its own tag cannot make the form grow without end.
        int waiting;
        boolean progressed;
        do {
            waiting = 0;
            progressed = false;
            List<Part> next = new ArrayList<>(parts.size());
            for (Part part : parts) {
                switch (part) {
                    case Text text -> next.add(text);
                    case Expr expr -> {
                        try {
                            next.add(new Text(expressions.apply(expr.expression(), context)));
                            progressed = true;
                        } catch (VariableNotInContextException notInContext) {
                            waiting++;
                            next.add(expr);
                        }
                    }
                    case Tag tag -> {
                        try {
                            RollResult roll = rolls.computeIfAbsent(tag.key(), key -> roll(tag.table(),
                                    parameters.getOrDefault(key, List.of()), context, roller, expressions));
                            next.add(new Text(partOf(roll, tag.table(), tag.part())));
                            progressed = true;
                        } catch (VariableNotInContextException notInContext) {
                            waiting++;
                            next.add(tag);
                        }
                    }
                }
            }
            parts = next;
        } while (waiting > 0 && progressed);

        // What still waits (a variable nobody sets, or tags that wait for each other) is left as it was written.
        StringBuilder out = new StringBuilder(form.length());
        for (Part part : parts) {
            String piece = switch (part) {
                case Text text -> text.text();
                case Expr expr -> expr.original();
                case Tag tag -> tag.raw();
            };
            if ((long) out.length() + piece.length() > MAX_OUTPUT_LENGTH) {
                throw new IllegalStateException("The filled-in form is longer than %d characters"
                        .formatted(MAX_OUTPUT_LENGTH));
            }
            out.append(piece);
        }
        return out.toString();
    }

    /** What is between {@code $[} and {@code ]}: the table, its label and part (null: none) and its parameters. */
    public record TagParts(String table, String label, String part, List<String> parameters) {

        /** The part of the roll the tag gives: its result, or the values of an attribute joined with {@code , }. */
        public String of(RollResult roll) {
            return partOf(roll, table, part);
        }
    }

    /**
     * The part of a roll on the table that a tag gives: its result, or the values of an attribute joined with
     * {@code , }; at most {@link RollBudget#MAX_RESULT_LENGTH} characters, as a result is.
     *
     * @throws IllegalStateException when the joined values would be longer
     */
    private static String partOf(RollResult roll, String table, String part) {
        if (part == null || part.equals(RESULT)) {
            return roll.string();
        }
        List<String> values = roll.attributes().get(part);
        long length = values.stream().mapToLong(value -> value.length() + 2L).sum();
        if (length > RollBudget.MAX_RESULT_LENGTH) {
            throw new IllegalStateException("The %s values of [%s] are longer than %d characters"
                    .formatted(part, table, RollBudget.MAX_RESULT_LENGTH));
        }
        return String.join(", ", values);
    }

    /**
     * Reads what is between {@code $[} and {@code ]}, e.g. {@code vapen#2.effekt race:elf, value=$sto+$sty}.
     *
     * @throws IllegalArgumentException when it is not a roll
     */
    public static TagParts readTag(String inner) {
        Tag tag = tag(inner.strip(), "$[" + inner + "]");
        if (tag == null) {
            throw new IllegalArgumentException("$[%s] is not a roll".formatted(inner));
        }
        return new TagParts(tag.table(), tag.label(), tag.part(), tag.parameters());
    }

    /**
     * A roll of the table in a scope of its own: it reads the form's variables and the tag's {@code name=expression}
     * ones, and what it sets stays in it.
     */
    public static RollResult roll(String table, List<String> parameters, VariableContext context,
                                   BiFunction<Roll, VariableContext, RollResult> roller,
                                   BiFunction<String, VariableContext, String> expressions) {
        VariableContext scope = context.child();
        List<String> plain = new ArrayList<>();
        for (String parameter : parameters) {
            assignment(parameter).ifPresentOrElse(a -> expressions.apply(a.written(), scope), () -> plain.add(parameter));
        }
        return roller.apply(new Roll(table, plain), scope);
    }

    /** A parameter {@code name=expression}: it sets the variable {@code $name} for the roll. */
    public record Assignment(String name, String expression) {

        /** As an expression that sets the variable: {@code name=expression}. */
        public String written() {
            return name + "=" + expression;
        }
    }

    /** The parameter as {@code name=expression}, when it is one (spaces around the = are fine). */
    public static Optional<Assignment> assignment(String parameter) {
        Matcher assignment = ASSIGNMENT.matcher(parameter.strip());
        return assignment.matches()
                ? Optional.of(new Assignment(assignment.group(1), assignment.group(2)))
                : Optional.empty();
    }

    /**
     * Sets the variables of {@code text}, {@code name=expression} separated by commas, in {@code scope}, in order.
     *
     * @throws IllegalArgumentException when a part is not {@code name=expression} or cannot be evaluated
     */
    public static void assignVariables(String text, VariableContext scope,
                                       BiFunction<String, VariableContext, String> expressions) {
        if (text == null) {
            return;
        }
        for (String part : splitParameters(text)) {
            String variable = part.strip();
            if (variable.isEmpty()) {
                continue;
            }
            Assignment assignment = assignment(variable).orElseThrow(
                    () -> new IllegalArgumentException("%s is not name=expression".formatted(variable)));
            expressions.apply(assignment.written(), scope);
        }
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
            if (part instanceof Tag tag) {
                if (!tables.contains(tag.table())) {
                    unknown.add(tag.table());
                }
                for (String parameter : tag.parameters()) {
                    assignment(parameter).ifPresent(a -> {
                        try {
                            DiceExpression.evaluate(a.expression(), _ -> 1, validatingContext);
                        } catch (RuntimeException ex) {
                            warnings.add("%s: %s: %s".formatted(tag.raw(), parameter, ex.getMessage()));
                        }
                    });
                }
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
            Part part = roll ? tag(inner, raw) : inner.isEmpty() ? null : new Expr(inner);
            if (part == null) {
                problems.add("Line %d: %s is not a roll".formatted(lines.of(i), raw));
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
        List<String> parameters = headAndRest.length < 2 ? List.of() : splitParameters(headAndRest[1]).stream()
                .map(String::strip)
                .filter(p -> !p.isEmpty())
                .toList();
        return new Tag(head.group(1), head.group(2), head.group(3), parameters, raw);
    }

    /** Split at the commas that are not inside parentheses or quotes, so {@code x=max($a, $b)} stays whole. */
    private static List<String> splitParameters(String text) {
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
