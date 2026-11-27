package se.eris.rrpg.remoterpg.generator.engine;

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

    private final String result;
    private final List<Part> parts;

    public static EvaluatableString from(String s) {
        return new EvaluatableString(s);
    }

    /**
     * @throws IllegalArgumentException when the text cannot be read (see {@link #problem(String)})
     */
    public EvaluatableString(String result) {
        this.result = result == null ? "" : result;
        this.parts = ResultTemplate.parse(this.result);
    }

    private EvaluatableString(String result, List<Part> parts) {
        this.result = result;
        this.parts = List.copyOf(parts);
    }

    /** Why the text cannot be read (an unclosed {@code ${} or {@code $[}, a bad table name), or null. */
    public static String problem(String result) {
        try {
            ResultTemplate.parse(result == null ? "" : result);
            return null;
        } catch (IllegalArgumentException e) {
            return e.getMessage();
        }
    }

    public static boolean isTableName(String name) {
        return name != null && name.matches(TABLE_NAME);
    }

    /** The tables {@code $[name]} rolls on, in order. */
    public List<String> getEvaluations() {
        return parts.stream().filter(p -> p instanceof Roll).map(p -> ((Roll) p).table()).toList();
    }

    /** With the entry's expression values and inline expressions filled in; the table rolls are left. */
    public EvaluatableString fill(List<String> values, Evaluator evaluator, VariableContext variables) {
        List<Part> filled = ResultTemplate.fill(parts, values, evaluator, variables);
        return new EvaluatableString(written(filled), filled);
    }

    /**
     * The text with each table roll replaced by its result, in order, and the rolls' attributes. Fails, as
     * {@link RollBudget#checkLength} does, before the text would grow too long, so a too long text is never built.
     */
    public RollResult apply(List<RollResult> evaluationResults, RollBudget budget, String tableName) {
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

    public String asString() {
        return result;
    }

    private static String written(List<Part> parts) {
        StringBuilder out = new StringBuilder();
        for (Part part : parts) {
            out.append(part instanceof Roll roll ? roll.written() : ((Text) part).text());
        }
        return out.toString();
    }
}
