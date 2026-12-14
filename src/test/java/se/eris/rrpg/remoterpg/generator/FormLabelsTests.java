package se.eris.rrpg.remoterpg.generator;

import com.fasterxml.jackson.annotation.JsonProperty;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.databind.json.JsonMapper;

import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class FormLabelsTests {

    /**
     * The cases of how a form keeps its labels, which the frontend's {@code form-labels.spec.ts} reads too, so both
     * find the same entry.
     */
    private static final Path CASES = Path.of("frontend", "src", "app", "core", "form-labels.cases.json");

    /** A case of the file: a form, how it keeps its labels, and the form without them. */
    record Case(@JsonProperty("case") String name, boolean yaml, String form, String stripped, Integer from,
                int removed, List<String> labels) {

        @Override
        public String toString() {
            return name;
        }
    }

    static List<Case> cases() {
        return List.of(JsonMapper.builder().build().readValue(CASES.toFile(), Case[].class));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("cases")
    void theLabelsAreTakenOut_andTheRestKeptAsItIs(Case c) {
        FormLabels.Stripped stripped = FormLabels.strip(c.form(), c.yaml());

        assertThat(stripped.text()).isEqualTo(c.stripped());
        assertThat(stripped.removed()).isEqualTo(c.removed());
        if (c.removed() > 0) {
            assertThat(stripped.from()).isEqualTo(c.from());
        }
    }

    @Test
    void theFilesCasesAreThere() {
        assertThat(cases()).hasSizeGreaterThan(20);
    }

    @Test
    void aLineOfTheTextIsTheFormsLine_countingTheLabels() {
        FormLabels.Stripped stripped = FormLabels.strip("type: NPC\nname: X\nlabels:\n  - A\nhp: 3\n", true);

        assertThat(stripped.originalLine(1)).isEqualTo(1);
        assertThat(stripped.originalLine(2)).isEqualTo(2);
        assertThat(stripped.originalLine(3)).isEqualTo(5);
        assertThat(FormLabels.strip("hp: 3\n", true).originalLine(1)).isEqualTo(1);
    }

    @Test
    void aFormIsYamlByItsExtension() {
        assertThat(FormLabels.isYaml("orch.yaml")).isTrue();
        assertThat(FormLabels.isYaml("Orch.YML")).isTrue();
        assertThat(FormLabels.isYaml("fälla.txt")).isFalse();
        assertThat(FormLabels.isYaml("notes.md")).isFalse();
        assertThat(FormLabels.isYaml("yaml")).isFalse();
    }
}
