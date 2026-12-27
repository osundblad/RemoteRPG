package se.eris.rrpg.remoterpg.generator;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.generator.engine.BasicEvaluator;
import se.eris.rrpg.remoterpg.generator.engine.Parameters;
import se.eris.rrpg.remoterpg.generator.engine.RollContext;
import se.eris.rrpg.remoterpg.generator.engine.table.RangeTable;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.generator.engine.table.TableEvaluation;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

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
    void countsItsRowsWithThoseOfItsSubTables() {
        EntryJson row = new EntryJson(1, null, "x", null, null, null, null, null, null);
        TableJson inner = new TableJson("inner", List.of(row), List.of());
        TableJson sub = new TableJson("sub", List.of(row, row), List.of(inner));

        assertThat(new TableJson("t", List.of(row, row, row), Arrays.asList(sub, null)).rows()).isEqualTo(6);
        assertThat(new TableJson("t", List.of(), List.of()).rows()).isZero();
    }

    @Test
    void labelsAreReadAndWritten_onlyWhenThereAreSome() {
        JsonMapper json = JsonMapper.builder().build();
        TableJson read = json.readValue("""
                {"name": "loot", "labels": ["Skatter", "Fällor"], "entries": [{"result": "x"}]}
                """, TableJson.class);

        assertThat(read.labels()).containsExactly("Skatter", "Fällor");
        assertThat(json.writeValueAsString(read)).startsWith("{\"name\":\"loot\",\"labels\":[\"Skatter\",\"Fällor\"]");
        assertThat(json.writeValueAsString(new TableJson("t", List.of(), List.of()))).doesNotContain("labels");
    }

    @Test
    void labelsAreKeptTrimmed_onceWhateverTheirCase_withoutBlanks() {
        TableJson table = new TableJson("t", Arrays.asList(" Skog ", "skog", null, " ", "Fälla", "FÄLLA"), null, null,
                null, List.of(), List.of(), null);

        assertThat(table.labels()).containsExactly("Skog", "Fälla");
        assertThat(new TableJson("t", null, null, null, List.of(), List.of(), null).labels()).isEmpty();
    }

    @Test
    void renamingAndRenamingAFormKeepTheLabels() {
        TableJson table = new TableJson("a table", List.of("Skog"), null, null, null, List.of(), List.of(), null);

        assertThat(table.withName("other").labels()).containsExactly("Skog");
        assertThat(table.withTableNames().labels()).containsExactly("Skog");
        assertThat(table.withFormRenamed("a.yaml", "b.yaml").labels()).containsExactly("Skog");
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

    @Test
    void theSearchFindsWhatTheTableGives_notHowItRolls() {
        TableJson coins = new TableJson("old_coins", List.of(
                new EntryJson(null, null, "Copper", null, null, null, null, null, null)), List.of());
        TableJson treasure = new TableJson("treasure", "weight", List.of("level"),
                Map.of("kind", List.of("loot")),
                Arrays.asList(
                        new EntryJson(3, null, "Gold", Map.of("value", Arrays.asList("10", null)), null,
                                List.of("rich"), List.of("$x = 3"), 1, null),
                        null,
                        new EntryJson(null, null, " ", null, Map.of("rich", "+2"), null, null, null, null),
                        new EntryJson(null, null, null, null, null, null, null, null, null)),
                Arrays.asList(coins, null, new TableJson(null, List.of(), List.of())), null);

        assertThat(treasure.searchLines())
                .containsExactly("kind: loot", "Gold", "value: 10, null", "old coins", "Copper");
        Map<String, List<String>> bare = new LinkedHashMap<>();
        bare.put("a", null);
        bare.put("b", List.of());
        assertThat(new TableJson("t", null, null, bare, List.of(), List.of(), null).searchLines())
                .containsExactly("a", "b");
    }

    /** So many names with the same hash: "Aa" and "BB" have the same, and so has every row of so many of them. */
    private static List<String> sameHash(int count) {
        return IntStream.range(0, count).mapToObj(i -> IntStream.range(0, 16)
                .mapToObj(bit -> (i >> bit & 1) == 0 ? "Aa" : "BB").collect(Collectors.joining())).toList();
    }

    /** Whoever makes a table chooses its names; tried one by one, 50,000 of the same hash take tens of seconds. */
    @ParameterizedTest
    @ValueSource(strings = {TableJson.TYPE_WEIGHT, TableJson.TYPE_RANGE})
    void namesWithTheSameHashDoNotSlowATableDown(String type) {
        List<String> names = sameHash(50_000);
        assertThat(names).doesNotHaveDuplicates().extracting(String::hashCode).containsOnly(names.getFirst().hashCode());
        Map<String, String> mods = names.stream().collect(Collectors.toMap(Function.identity(), _ -> "*2"));
        EntryJson row = new EntryJson(1, "*", "a", null, mods, names, null, null, null);
        List<TableJson> subTables = names.stream().map(n -> new TableJson(n, List.of(), List.of())).toList();
        TableJson table = new TableJson("t", type, names, null, List.of(row), subTables, null);

        assertTimeoutPreemptively(Duration.ofSeconds(5), () -> assertThat(table.toModel().getSubTables()).hasSize(50_000));
    }

    /** A table may have hundreds of thousands of rows and sub-tables, so those without names share what is empty. */
    @Test
    void whatIsEmptyTakesNoMemoryOfItsOwn() {
        EntryJson empty = new EntryJson(null, null, null, null, null, null, null, null, null);
        Table table = new TableJson("t", List.of(empty), List.of(new TableJson("sub", List.of(), List.of()))).toModel();

        assertThat(table.getParameters()).isSameAs(Set.of());
        assertThat(table.getSubTables().get("sub").getSubTables()).isSameAs(Map.of());
        assertThat(Parameters.copyOf(new HashSet<>())).isSameAs(Set.of());
        assertThat(Parameters.parse(List.of(" "))).isSameAs(Set.of());
    }
}
