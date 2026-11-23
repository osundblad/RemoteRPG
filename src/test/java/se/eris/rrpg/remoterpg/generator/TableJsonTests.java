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
import static org.assertj.core.api.Assertions.entry;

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

    @Test
    void theFormsOfARowAreReadAndWritten_andOtherRowsDoNotMentionThem() {
        JsonMapper json = JsonMapper.builder().build();
        TableJson read = json.readValue("""
                {"name": "t", "entries": [{"result": "a"}, {"result": "b", "forms": {"orc.yaml": "$1", "a.yaml": 2}}]}
                """, TableJson.class);

        assertThat(read.entries().get(1).forms()).containsExactly(entry("orc.yaml", "$1"), entry("a.yaml", "2"));
        String written = json.writeValueAsString(read);
        assertThat(written).contains("\"forms\":{\"orc.yaml\":\"$1\",\"a.yaml\":\"2\"}");
        assertThat(written.indexOf("forms")).isEqualTo(written.lastIndexOf("forms"));
    }

    @Test
    void aFormIsRenamedInTheRowsThatHaveItFilledIn_alsoInSubTables() {
        TableJson table = JsonMapper.builder().build().readValue("""
                {"name": "t", "attributes": {"orc.yaml": ["orc.yaml"]}, "entries": [
                  {"result": "orc.yaml", "forms": {"wolf.yaml": "1", "orc.yaml": "$1"}}, {"result": "x"}, null],
                 "subTables": [{"name": "s", "entries": [{"forms": {"orc.yaml": "1", "orch.yaml": "2"}}]}, null]}
                """, TableJson.class);

        assertThat(table.rollsForm("orc.yaml")).isTrue();
        assertThat(table.rollsForm("orch.yaml")).isTrue();
        assertThat(table.rollsForm("bear.yaml")).isFalse();
        TableJson renamed = table.withFormRenamed("orc.yaml", "orch.yaml");
        assertThat(renamed.rollsForm("orc.yaml")).isFalse();
        assertThat(renamed.attributes()).isEqualTo(table.attributes());
        assertThat(renamed.entries().getFirst().result()).isEqualTo("orc.yaml");
        assertThat(renamed.entries().getFirst().forms()).containsExactly(entry("wolf.yaml", "1"), entry("orch.yaml", "$1"));
        assertThat(renamed.entries().get(1)).isEqualTo(table.entries().get(1));
        assertThat(renamed.subTables().getFirst().entries().getFirst().forms())
                .containsExactly(entry("orch.yaml", "(1) + (2)"));
    }
}
