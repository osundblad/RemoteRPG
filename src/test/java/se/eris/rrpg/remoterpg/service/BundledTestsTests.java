package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The tests of the bundled systems' campaign settings (the copies in {@code src/test/resources/data}), as the server
 * checks them when the settings file is uploaded: their formulas read only the system's stats, attributes and derived
 * values, and judge a roll as the game does.
 */
class BundledTestsTests {

    /** The file's tests, as the frontend reads them and sends them to the server. */
    @SuppressWarnings("unchecked")
    private static TestRules tests(String system) throws IOException {
        Map<String, Object> tests = (Map<String, Object>) BundledInitiativeTests.settings(system).get("tests");
        assertThat(tests).as("tests").isNotNull();
        Map<String, Object> levels = (Map<String, Object>) tests.getOrDefault("levels", Map.of());
        List<TestRules.Level> read = new LinkedHashMap<>(levels).entrySet().stream().map(e -> {
            Map<String, Object> level = (Map<String, Object>) e.getValue();
            return new TestRules.Level(e.getKey(), String.valueOf(level.get("when")), (Boolean) level.get("success"));
        }).toList();
        return new TestRules((String) tests.get("skill roll"), (String) tests.get("skill target"),
                (String) tests.get("stat roll"), (String) tests.get("stat target"),
                "at least".equals(tests.get("compare")) ? TestRules.Compare.AT_LEAST : TestRules.Compare.AT_MOST,
                read);
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource({"Dungeons & Dragons 5E", "Drakar & Demoner", "RuneQuest"})
    void theFormulasReadOnlyWhatTheSystemsSheetsHave(String system) throws IOException {
        SheetTests.validate(tests(system), BundledInitiativeTests.names(BundledInitiativeTests.settings(system)));
    }

    /** A test of a skill or a stat of this value, the die coming up {@code die}: its total, success and level. */
    @ParameterizedTest(name = "{0}: {1} {2} rolling {3}")
    @CsvSource(delimiter = '|', nullValues = "-", value = {
            "RuneQuest|skill|60|3|3|true|Critical",
            "RuneQuest|skill|60|12|12|true|Special",
            "RuneQuest|skill|60|60|60|true|-",
            "RuneQuest|skill|60|98|98|false|Fumble",
            "RuneQuest|skill|2|5|5|true|-",
            "RuneQuest|skill|120|96|96|false|-",
            "RuneQuest|stat|13|65|65|true|-",
            "Drakar & Demoner|skill|13|2|2|true|Perfekt",
            "Drakar & Demoner|skill|13|13|13|true|-",
            "Drakar & Demoner|stat|17|18|18|false|-",
            "Drakar & Demoner|skill|19|20|20|false|Fummel",
            "Dungeons & Dragons 5E|skill|5|12|17|-|-",
            "Dungeons & Dragons 5E|skill|5|20|25|-|Natural 20",
            "Dungeons & Dragons 5E|stat|8|1|0|-|Natural 1"})
    void aRollIsJudgedAsTheGameDoes(String system, String what, int value, int die, int total, Boolean success,
                                    String level) throws IOException {
        DiceNotation.RolledRoll roll = SheetTests.roll(tests(system), what.equals("stat"), value,
                VariableContext.newInstance(), _ -> die);

        assertThat(roll.total()).isEqualTo(total);
        assertThat(roll.success()).isEqualTo(success);
        assertThat(roll.level()).isEqualTo(level);
    }
}
