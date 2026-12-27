package se.eris.rrpg.remoterpg.generator;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.generator.FormParser.Expr;
import se.eris.rrpg.remoterpg.generator.FormParser.Parsed;
import se.eris.rrpg.remoterpg.generator.FormParser.Part;
import se.eris.rrpg.remoterpg.generator.FormParser.Tag;
import se.eris.rrpg.remoterpg.generator.FormParser.Text;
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
import java.util.function.Consumer;
import java.util.stream.Collectors;
import java.util.function.Supplier;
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
 * Tags that cannot be read are left as they are. {@link FormParser} reads the form into its parts.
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

    /**
     * A roll on {@code table} with the parameters (without the {@code name=expression} ones, which are variables).
     */
    public record Roll(String table, List<String> parameters) {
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
     * A form filled in as {@link #fill(String, List, Evaluator, RollBudget.Output)} fills a text, without its labels
     * ({@link FormLabels}; {@code yaml} says how the form keeps them): they say what the form is, and are no part of
     * what it makes. A {@link LineException} says the line of the form as it is written, its labels counted.
     */
    public static String fill(String form, boolean yaml, List<Table> tables, Evaluator evaluator,
                              RollBudget.Output output) {
        FormLabels.Stripped stripped = FormLabels.strip(form, yaml);
        try {
            return fill(stripped.text(), tables, evaluator, output);
        } catch (LineException e) {
            throw e.atLine(stripped.originalLine(e.line()));
        }
    }

    /**
     * The text with its tags filled in. {@code roller} rolls a table with the variables it may read,
     * {@code expressions} evaluates an expression; what they throw is passed on as a {@link LineException} that says
     * the line of the tag or expression, except a missing variable, which leaves the tag as it is until the variable is
     * set, and a roll too large or too long, passed on as it is. Each pass calls them for every part still waiting, so
     * they are where a time limit is checked (see {@link RollBudget.Output#timed}).
     */
    public static @NonNull String fill(String form, BiFunction<Roll, VariableContext, RollResult> roller,
                                       BiFunction<String, VariableContext, String> expressions) {
        VariableContext context = VariableContext.newInstance();
        List<Part> parts = FormParser.parse(form).parts();
        Map<String, List<String>> parameters = rollParameters(parts, _ -> {
        });
        Map<String, RollResult> rolls = new HashMap<>();
        // What the filled-in form holds so far: its literal text and each part filled in, counted as it is made, so a
        // form of many long tags or expressions stops before it makes them all.
        long made = parts.stream().mapToLong(part -> part instanceof Text text ? text.text().length() : 0).sum();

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
                            String value = at(expr.line(), () -> expressions.apply(expr.expression(), context));
                            made = counted(made, value);
                            next.add(new Text(value));
                            progressed = true;
                        } catch (VariableNotInContextException notInContext) {
                            waiting++;
                            next.add(expr);
                        }
                    }
                    case Tag tag -> {
                        try {
                            String value = at(tag.line(), () -> partOf(rolls.computeIfAbsent(tag.key(),
                                    key -> roll(tag.table(), parameters.getOrDefault(key, List.of()), context,
                                            roller, expressions)), tag.table(), tag.part()));
                            made = counted(made, value);
                            next.add(new Text(value));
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
                throw tooLong();
            }
            out.append(piece);
        }
        return out.toString();
    }

    /**
     * What a tag or expression on the line {@code line} gives, filled in by {@code part}; a failure is passed on as a
     * {@link LineException} of that line. A missing variable, which the part waits for, and a roll too large or too
     * long ({@link RollBudget.RollTooLargeException}), which is the request's rather than the line's, pass as they are.
     */
    private static String at(int line, Supplier<String> part) {
        try {
            return part.get();
        } catch (VariableNotInContextException | RollBudget.RollTooLargeException e) {
            throw e;
        } catch (IllegalArgumentException | IllegalStateException e) {
            throw new LineException(line, e);
        }
    }

    /**
     * A tag or expression of a form that could not be filled in: the line of the form it is on (from 1), and why, as
     * its cause, whose message it has.
     */
    public static final class LineException extends IllegalStateException {

        private final int line;

        LineException(int line, RuntimeException cause) {
            super(cause.getMessage(), cause);
            this.line = line;
        }

        /** The line of the form that the tag or expression is on, from 1. */
        public int line() {
            return line;
        }

        /** The same failure on the line {@code other}: the line it is on in the form as written. */
        @NonNull LineException atLine(int other) {
            return other == line ? this : new LineException(other, (RuntimeException) getCause());
        }
    }

    /** {@code made} with {@code value} added; fails once the filled-in form would be longer than it may be. */
    private static long counted(long made, String value) {
        long total = made + value.length();
        if (total > MAX_OUTPUT_LENGTH) {
            throw tooLong();
        }
        return total;
    }

    private static @NonNull IllegalStateException tooLong() {
        return new IllegalStateException("The filled-in form is longer than %d characters"
                .formatted(MAX_OUTPUT_LENGTH));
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
    private static String partOf(RollResult roll, String table, @Nullable String part) {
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
    public static @NonNull TagParts readTag(String inner) {
        Tag tag = FormParser.tag(inner.strip(), "$[" + inner + "]", 0);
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
        public @NonNull String written() {
            return name + "=" + expression;
        }
    }

    /** The parameter as {@code name=expression}, when it is one (spaces around the = are fine). */
    public static @NonNull Optional<Assignment> assignment(String parameter) {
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
    public static void assignVariables(@Nullable String text, VariableContext scope,
                                       BiFunction<String, VariableContext, String> expressions) {
        if (text == null) {
            return;
        }
        for (String part : FormParser.splitParameters(text)) {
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
        Parsed parsed = FormParser.parse(text);
        Messages warnings = new Messages();
        parsed.problems().forEach(warnings::add);
        rollParameters(parsed.parts(), warnings::add);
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
            } else if (part instanceof Expr(String expression, int _)) {
                try {
                    DiceExpression.evaluate(expression, _ -> 1, validatingContext);
                } catch (RuntimeException ex) {
                    warnings.add("${%s}: %s".formatted(expression, ex.getMessage()));
                }
            }
        }
        unknown.forEach(name -> warnings.add("There is no table called " + name));
        validatingContext.missingVariables().forEach(name -> warnings.add("There is no variable named " + name));
        return warnings.list();
    }

    /**
     * The parameters of each roll, from its first tag with any; {@code warn} is told of later tags with others.
     */
    private static Map<String, List<String>> rollParameters(List<Part> parts, Consumer<String> warn) {
        Map<String, List<String>> parameters = new HashMap<>();
        // Made once for each roll, as very many tags may be compared with a first one of very many parameters
        Map<String, Set<String>> firsts = new HashMap<>();
        for (Part part : parts) {
            if (!(part instanceof Tag tag)) {
                continue;
            }
            List<String> first = parameters.get(tag.key());
            if (first == null || first.isEmpty()) {
                parameters.put(tag.key(), tag.parameters());
                firsts.put(tag.key(), new LinkedHashSet<>(tag.parameters()));
            } else if (!tag.parameters().isEmpty()
                    && !firsts.get(tag.key()).equals(new LinkedHashSet<>(tag.parameters()))) {
                warn.accept("%s: the roll %s already has the parameters %s".formatted(
                        Messages.cut(tag.raw(), Messages.MAX_NAME), Messages.cut(tag.key(), Messages.MAX_NAME),
                        first.stream().limit(10).map(p -> Messages.cut(p, Messages.MAX_NAME))
                                .collect(Collectors.joining(", ")) + (first.size() > 10 ? ", ..." : "")));
            }
        }
        return parameters;
    }
}
