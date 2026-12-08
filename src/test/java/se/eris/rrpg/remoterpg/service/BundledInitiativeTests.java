package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.yaml.snakeyaml.Yaml;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.generator.VariableContext;
import se.eris.rrpg.remoterpg.generator.engine.DiceExpression;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The initiative of the bundled systems' campaign settings (the copies in {@code src/test/resources/data}), as the
 * server checks it when the settings file is uploaded: its formulas read only the system's stats, attributes and
 * derived values, and give the game's values.
 */
class BundledInitiativeTests {

    private static final Path SYSTEMS = Path.of("src", "test", "resources", "data");

    /** A system's campaign settings file, read as YAML. */
    @SuppressWarnings("unchecked")
    private static Map<String, Object> settings(String system) throws IOException {
        return new Yaml().load(Files.readString(SYSTEMS.resolve(system).resolve("campaign settings.yaml")));
    }

    /** What a formula of the system may read: its stats' abbreviations, attributes' keys and derived values' names. */
    @SuppressWarnings("unchecked")
    private static Set<String> names(Map<String, Object> settings) {
        Set<String> readable = new HashSet<>();
        for (String key : List.of("stats", "attributes")) {
            Object section = settings.get(key);
            if (section instanceof Map<?, ?> map) {
                map.keySet().forEach(k -> readable.add(String.valueOf(k)));
            }
        }
        Object derived = settings.get("derived values");
        List<String> derivedNames = derived instanceof Map<?, ?> map
                ? map.keySet().stream().map(String::valueOf).toList() : List.of();
        return InitiativeRolls.names(readable, derivedNames);
    }

    /** The formulas of the file's initiative; a file's words for the other settings are the frontend's to read. */
    @SuppressWarnings("unchecked")
    private static InitiativeRules initiative(Map<String, Object> settings) {
        Map<String, Object> initiative = (Map<String, Object>) settings.get("initiative");
        assertThat(initiative).as("initiative").isNotNull();
        Object ties = initiative.get("ties");
        return InitiativeRules.DEFAULT
                .withFormula((String) initiative.get("formula"))
                .withWithoutSheet((String) initiative.get("without sheet"))
                .withTies(ties == null ? List.of() : ((List<Object>) ties).stream().map(String::valueOf).toList())
                .withSurprisedFormula((String) initiative.get("surprised formula"));
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource({"Dungeons & Dragons 5E", "Drakar & Demoner", "RuneQuest"})
    void theFormulasReadOnlyWhatTheSystemsSheetsHave(String system) throws IOException {
        Map<String, Object> settings = settings(system);
        InitiativeRolls.validate(initiative(settings), names(settings));
    }

    /**
     * The value of a PC/NPC with these stats, every die rolling {@code die}: D&D adds the DEX modifier, Drakar &
     * Demoner SMI, and RuneQuest's strike ranks are those of AGI and SIZ.
     */
    @ParameterizedTest(name = "{0} with {1}: {3}")
    @CsvSource(delimiter = '|', value = {
            "Dungeons & Dragons 5E|DEX=14|10|12", "Dungeons & Dragons 5E|DEX=7|1|-1",
            "Drakar & Demoner|SMI=13|7|20",
            "RuneQuest|AGI=14,SIZ=13|1|4", "RuneQuest|AGI=19,SIZ=22|1|0", "RuneQuest|AGI=5,SIZ=6|1|8"})
    void theFormulaGivesTheGamesValue(String system, String stats, int die, int value) throws IOException {
        VariableContext variables = VariableContext.newInstance();
        for (String stat : stats.split(",")) {
            String[] parts = stat.split("=");
            variables.put(parts[0], Double.parseDouble(parts[1]));
        }
        String formula = initiative(settings(system)).formula();
        assertThat(DiceExpression.evaluate(formula, _ -> die, variables)).isEqualTo(String.valueOf(value));
    }
}
