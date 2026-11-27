package se.eris.rrpg.remoterpg.generator.engine.table;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A weight modifier's condition, on a whole table read from its file: true as an expression's value is
 * ({@code DiceExpression.truthy}), anything but empty and "0".
 */
class WeightConditionTests {

    /** "yes" only counts when its modifier's condition, the variable {@code $x}, is true; else the fallback. */
    private static final Table TABLE = JsonMapper.builder().build().readValue("""
            {"name": "t", "entries": [
              {"result": "yes", "weight": 0, "weightMods": {"${$x}": "=1"}},
              {"result": "no", "fallback": true}]}""", TableJson.class).toModel();

    @ParameterizedTest(name = "$x = [{0}] gives {1}")
    @CsvSource(value = {"0.0|yes", "00|yes", "1|yes", "no|yes", "0|no", "''|no"}, delimiter = '|')
    void aTextVariableIsTrueUnlessEmptyOrZero(String x, String expected) {
        VariableContext variables = VariableContext.newInstance();
        variables.put("x", x);

        String rolled = TableEvaluation.fromTables(RollContext.of(new BasicEvaluator(), Parameters.from(), variables),
                List.of(TABLE)).roll("t").string();

        assertThat(rolled).isEqualTo(expected);
    }
}
