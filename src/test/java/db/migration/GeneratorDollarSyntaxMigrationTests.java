package db.migration;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

/** The stored tables are rewritten from the old syntax to the one that is read now. */
class GeneratorDollarSyntaxMigrationTests {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @ParameterizedTest(name = "[{0}] -> [{1}]")
    @CsvSource(value = {
            "turns [direction] ${1}m|turns $[direction] $1m",
            "$[already] and [old]|$[already] and $[old]",
            "${ 2 } gp|$2 gp",
            "${d(6)} [metal]|${d(6)} $[metal]",
            "$$[literal] $${1}|$$$[literal] $${1}",
            "a [not a table] or []|a [not a table] or []",
            "$1 and $$|$1 and $$",
            "Väg [vägar_2]|Väg $[vägar_2]"}, delimiter = '|')
    void resultsGetTheDollarSyntax(String old, String rewritten) {
        assertThat(V71__generator_dollar_syntax.dollarSyntax(old, true)).isEqualTo(rewritten);
    }

    @Test
    void attributeValuesKeepTheirBracketsButGetTheNewRefs() {
        assertThat(V71__generator_dollar_syntax.dollarSyntax("[x] costs ${1}", false)).isEqualTo("[x] costs $1");
    }

    @Test
    void aWholeTableIsRewrittenWhereTheOldSyntaxMeantSomething() {
        String old = """
                {"name": "paths", "type": "weight", "parameters": ["ras:alv"],
                 "attributes": {"kind": ["path [a]", "${1} m"]},
                 "entries": [
                   {"weight": 3, "result": "turns [direction] ${1}m", "expressions": ["Math.min(d(5), d(5))*5"],
                    "attributes": {"note": ["[keep]"]}, "weightMods": {"${Math.max($sty, 1) < 7}": "X"}},
                   {"range": "1-4", "result": "ends"}
                 ],
                 "subTables": [{"name": "direction", "value": "Math.floor($value)",
                   "entries": [{"result": "[deeper]"}]}]}
                """;

        JsonNode table = JSON.readTree(V71__generator_dollar_syntax.rewrite(old));

        JsonNode row = table.get("entries").get(0);
        assertThat(row.get("result").asString()).isEqualTo("turns $[direction] $1m");
        assertThat(row.get("expressions").get(0).asString()).isEqualTo("min(d(5), d(5))*5");
        assertThat(row.get("attributes").get("note").get(0).asString()).isEqualTo("[keep]");
        assertThat(row.get("weightMods").properties()).singleElement()
                .satisfies(mod -> assertThat(mod.getKey()).isEqualTo("${max($sty, 1) < 7}"));
        assertThat(table.get("attributes").get("kind").get(0).asString()).isEqualTo("path [a]");
        assertThat(table.get("attributes").get("kind").get(1).asString()).isEqualTo("$1 m");
        assertThat(table.get("parameters").get(0).asString()).isEqualTo("ras:alv");
        assertThat(table.get("entries").get(1).get("range").asString()).isEqualTo("1-4");
        JsonNode sub = table.get("subTables").get(0);
        assertThat(sub.get("name").asString()).isEqualTo("direction");
        assertThat(sub.get("value").asString()).isEqualTo("floor($value)");
        assertThat(sub.get("entries").get(0).get("result").asString()).isEqualTo("$[deeper]");
    }

    @Test
    void aTableInTheCurrentSyntaxIsLeftAsItIs() {
        String current = JSON.writeValueAsString(JSON.readTree("""
                {"name": "t", "entries": [{"result": "$[a] $1 ${d(6)}", "expressions": ["min(1, 2)"]}]}"""));
        assertThat(V71__generator_dollar_syntax.rewrite(current)).isEqualTo(current);
        assertThat(V71__generator_dollar_syntax.rewrite("not json")).isEqualTo("not json");
    }
}
