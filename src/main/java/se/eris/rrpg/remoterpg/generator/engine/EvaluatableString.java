package se.eris.rrpg.remoterpg.generator.engine;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.ResultTemplate.Part;
import se.eris.rrpg.remoterpg.generator.engine.ResultTemplate.Roll;
import se.eris.rrpg.remoterpg.generator.engine.ResultTemplate.Text;

import java.util.List;
import java.util.regex.Pattern;

/**
 * An entry's result text, read once into its parts (see {@link ResultTemplate}): {@code $[name]} is replaced by a
 * roll on the table of that name, after the expressions are filled in. Kept as parts, so a literal {@code $[} written
 * {@code $$[} is never rolled.
 */
public class EvaluatableString {

    /** Letters (any language and case), digits and underscores. */
    public static final String TABLE_NAME = "[\\p{L}\\p{N}_]+";

    /**
     * A variable name: a letter (any language and case, so {@code åsa} is one), then letters, digits and underscores.
     * Forms assign it ({@code åsa=3d6}) and expressions read it ({@code $åsa}).
     */
    public static final String VARIABLE_NAME = "\\p{L}[\\p{L}\\p{Nd}_]*";

    /**
     * {@code name=} or {@code name = } before an expression, which sets the variable (but not {@code name==}, a
     * comparison); spaces before it are part of it. Group 1 is the name. Forms, expressions and the variables a table
     * reads all tell an assignment by it.
     */
    public static final Pattern ASSIGNMENT = Pattern.compile("\\s*(" + VARIABLE_NAME + ")\\s*=(?!=)");

    private final List<Part> parts;

    /**
     * @throws IllegalArgumentException when the text cannot be read (see {@link #problem(String)})
     */
    public EvaluatableString(@Nullable String result) {
        this.parts = ResultTemplate.parse(result == null ? "" : result);
    }

    private EvaluatableString(List<Part> parts) {
        this.parts = List.copyOf(parts);
    }

    /** Why the text cannot be read (an unclosed {@code ${} or {@code $[}, a bad table name), or null. */
    public static @Nullable String problem(@Nullable String result) {
        try {
            ResultTemplate.parse(result == null ? "" : result);
            return null;
        } catch (IllegalArgumentException e) {
            return e.getMessage();
        }
    }

    public static boolean isTableName(@Nullable String name) {
        return name != null && name.matches(TABLE_NAME);
    }

    /**
     * The tag of a {@code $[...]} inside a table's {@code ${...}}, which holds only a table name: it rolls the table,
     * with no parameters or value of its own.
     *
     * @throws IllegalArgumentException when the tag is not a table name
     */
    public static String requireTableName(String tag) {
        if (!isTableName(tag)) {
            throw new IllegalArgumentException(
                    "$[%s] in a table's ${...} holds only a table name (letters, digits, _)".formatted(tag));
        }
        return tag;
    }

    /** The tables {@code $[name]} rolls on, in order. */
    public @NonNull List<String> getEvaluations() {
        return parts.stream().filter(p -> p instanceof Roll).map(p -> ((Roll) p).table()).toList();
    }

    /**
     * With the entry's expression values and inline expressions filled in; the table rolls are left. Fails before the
     * text would grow too long, see {@link ResultTemplate#fill}.
     */
    public @NonNull EvaluatableString fill(List<String> values, Evaluator evaluator, VariableContext variables,
                                           RollBudget budget, String tableName) {
        List<Part> filled = ResultTemplate.fill(parts, values, evaluator, variables, budget, tableName);
        return new EvaluatableString(filled);
    }

    /**
     * The text with each table roll replaced by its result, in order, and the rolls' attributes. Fails, as
     * {@link RollBudget#checkLength} does, before the text would grow too long, so a too long text is never built.
     */
    public @NonNull RollResult apply(List<RollResult> evaluationResults, RollBudget budget, String tableName) {
        StringBuilder out = new StringBuilder();
        int roll = 0;
        for (Part part : parts) {
            String piece = null;
            if (part instanceof Roll written) {
                piece = roll < evaluationResults.size() ? evaluationResults.get(roll).string() : written.written();
                roll++;
            } else if (part instanceof Text(String text)) {
                piece = text;
            }
            if (piece != null) {
                budget.checkLength(tableName, (long) out.length() + piece.length());
                out.append(piece);
            }
        }
        return new RollResult(out.toString(),
                Attributes.merged(evaluationResults.stream().map(RollResult::attributes).toList()));
    }
}
