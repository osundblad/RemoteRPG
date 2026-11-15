package se.eris.rrpg.remoterpg.generator.engine;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** An entry's result text, where {@code [name]} is replaced by a roll on the table of that name. */
public class EvaluatableString {

    /** Letters (any language and case), digits and underscores. */
    public static final String TABLE_NAME = "[\\p{L}\\p{N}_]+";
    private static final Pattern PATTERN_TABLE = Pattern.compile("\\[(" + TABLE_NAME + ")]");
    private static final Pattern VALID = Pattern.compile("^[^\\[\\]]*(" + PATTERN_TABLE.pattern() + "[^\\[\\]]*)*$");

    private final String result;

    public static EvaluatableString from(String s) {
        return new EvaluatableString(s);
    }

    public EvaluatableString(String result) {
        if (result == null) {
            result = "";
        }
        if (!VALID.matcher(result).matches()) {
            throw new IllegalArgumentException(
                    "Brackets must hold a table name (letters, digits, _) in [%s]".formatted(result));
        }
        this.result = result;
    }

    public static boolean isValid(String result) {
        return result == null || VALID.matcher(result).matches();
    }

    public static boolean isTableName(String name) {
        return name != null && name.matches(TABLE_NAME);
    }

    public List<String> getEvaluations() {
        Matcher matcher = PATTERN_TABLE.matcher(result);
        List<String> evaluations = new ArrayList<>();
        while (matcher.find()) {
            evaluations.add(matcher.group(1));
        }
        return evaluations;
    }

    public RollResult apply(List<RollResult> evaluationResults) {
        String evaluatedResult = result;
        for (RollResult rollResult : evaluationResults) {
            evaluatedResult = PATTERN_TABLE.matcher(evaluatedResult)
                    .replaceFirst(Matcher.quoteReplacement(rollResult.string()));
        }
        return new RollResult(evaluatedResult, evaluationResults.stream()
                .map(RollResult::attributes)
                .reduce(Attributes.empty(), Attributes::merge));
    }

    public String asString() {
        return result;
    }

    public EvaluatableString applyExpressions(List<EvaluatedExpression> expressions) {
        EvaluatableString evaluatableString = this;
        for (EvaluatedExpression expression : expressions) {
            evaluatableString = evaluatableString.applyExpression(expression);
        }
        return evaluatableString;
    }

    public EvaluatableString applyExpression(EvaluatedExpression evaluatedExpression) {
        return new EvaluatableString(
                result.replace(evaluatedExpression.expressionRef(), evaluatedExpression.expressionResult()));
    }
}
