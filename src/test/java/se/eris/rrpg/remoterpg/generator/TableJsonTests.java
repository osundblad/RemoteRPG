package se.eris.rrpg.remoterpg.generator;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.table.RangeTable;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class TableJsonTests {

    private static final TableJson SKADEBONUS = new TableJson("skade bonus", "range", null, null, List.of(
            new EntryJson(null, "*-25", "d4", null, null, null, null, null, null),
            new EntryJson(null, "26-*", "${floor($value/10)}d6", null, null, null, null, null, null)),
            List.of(), "$value");

    @Test
    void renamingKeepsTheValue() {
        assertThat(SKADEBONUS.withName("other").value()).isEqualTo("$value");
        assertThat(SKADEBONUS.withTableNames().name()).isEqualTo("skade_bonus");
        assertThat(SKADEBONUS.withTableNames().value()).isEqualTo("$value");
    }

    @Test
    void theShortConstructorHasNoValue() {
        assertThat(new TableJson("t", List.of(), List.of()).value()).isNull();
    }

    @Test
    void theModelRollsWithTheValue() {
        Table model = SKADEBONUS.withTableNames().toModel();
        VariableContext variables = VariableContext.newInstance();
        variables.put("value", 31.0);

        assertThat(model).isInstanceOf(RangeTable.class);
        assertThat(TableEvaluation.fromTables(RollContext.of(new BasicEvaluator(), Parameters.empty(), variables),
                List.of(model)).roll("skade_bonus").string()).isEqualTo("3d6");
    }

    @Test
    void theValueIsReadAndWrittenAsJson() {
        JsonMapper json = JsonMapper.builder().build();
        TableJson read = json.readValue("""
                {"name": "r", "type": "range", "value": "STO", "entries": [{"range": "*", "result": "x"}]}
                """, TableJson.class);

        assertThat(read.value()).isEqualTo("STO");
        assertThat(json.writeValueAsString(read)).contains("\"value\":\"STO\"");
        assertThat(json.writeValueAsString(new TableJson("t", List.of(), List.of()))).doesNotContain("value");
    }

    @Test
    void aFallbackRowIsReadAndWritten_andOtherRowsDoNotMentionIt() {
        JsonMapper json = JsonMapper.builder().build();
        TableJson read = json.readValue("""
                {"name": "t", "entries": [{"result": "a"}, {"fallback": true, "result": "none"}]}
                """, TableJson.class);

        assertThat(read.entries()).extracting(EntryJson::fallsBack).containsExactly(false, true);
        String written = json.writeValueAsString(read);
        assertThat(written).contains("\"fallback\":true").doesNotContain("fallsBack");
        assertThat(written.indexOf("fallback")).isEqualTo(written.lastIndexOf("fallback"));
    }
}
