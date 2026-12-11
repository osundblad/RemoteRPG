package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.io.IOException;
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
        List<TestRules.Level> levels = ((List<Map<String, Object>>) tests.getOrDefault("levels", List.of())).stream()
                .map(level -> {
                    Map<String, Object> confirm = (Map<String, Object>) level.get("confirm");
                    return new TestRules.Level((String) level.get("name"), String.valueOf(level.get("when")),
                            (Boolean) level.get("success"), check(confirm),
                            confirm != null && "failure".equals(confirm.get("confirmed by"))
                                    ? TestRules.ConfirmedBy.FAILURE : TestRules.ConfirmedBy.SUCCESS);
                }).toList();
        List<TestRules.Difficulty> difficulties = ((List<Map<String, Object>>) tests.getOrDefault("difficulties",
                List.of())).stream().map(d -> new TestRules.Difficulty((String) d.get("name"), (String) d.get("target"),
                check((Map<String, Object>) d.get("first")))).toList();
        return new TestRules((String) tests.get("skill roll"), (String) tests.get("skill target"),
                (String) tests.get("stat roll"), (String) tests.get("stat target"),
                "at least".equals(tests.get("compare")) ? TestRules.Compare.AT_LEAST : TestRules.Compare.AT_MOST,
                levels, difficulties);
    }

    private static TestRules.Check check(Map<String, Object> check) {
        return check == null ? null
                : new TestRules.Check(String.valueOf(check.get("roll")), String.valueOf(check.get("target")));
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
            "Drakar & Demoner|skill|13|13|13|true|-",
            "Drakar & Demoner|stat|17|18|18|false|-",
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

    /**
     * Drakar och Demoner Expert's perfect rolls and fumbles, by GL: a skill of this value rolled as hard as
     * {@code difficulty} with the modifier {@code mod}, the dice coming up as listed (the test, then its confirmation).
     */
    @ParameterizedTest(name = "FV {0}, {1} {2}: {3} gives {4} {5}")
    @CsvSource(delimiter = '|', nullValues = "-", value = {
            "13|Normal|0|1 5|true|Perfekt",
            "13|Normal|0|1 15|true|-",
            "13|Normal|0|20 15|false|Fummel",
            "13|Normal|0|20 5|false|-",
            "13|Normal|0|13|true|-",
            "13|Normal|0|14|false|-",
            "22|Normal|0|1|true|Perfekt",
            "22|Normal|0|2 1|true|Perfekt",
            "22|Normal|0|2 3|true|-",
            "22|Normal|0|20 20|false|Fummel",
            "22|Normal|0|20 7|false|-",
            "3|Normal|-5|20|false|Fummel",
            "3|Normal|-5|1|true|-",
            "0|Normal|0|1|false|-",
            "7|Lätt|0|14|true|-",
            "7|Lätt|0|15|false|-",
            "13|Svår|0|6|true|-",
            "13|Svår|0|7|false|-",
            "13|Kritisk|0|7|false|-",
            "13|Kritisk|0|1 9|true|-"})
    void drakarOchDemonerExpertJudgesAsTheBookSays(int value, String difficulty, int mod, String dice,
                                                   boolean success, String level) throws IOException {
        TestRules rules = tests("Drakar & Demoner");
        java.util.Deque<Integer> rolled = new java.util.ArrayDeque<>(java.util.Arrays.stream(dice.trim().split(" "))
                .map(Integer::valueOf).toList());

        DiceNotation.RolledRoll roll = SheetTests.roll(rules, false, value, rules.difficulty(difficulty), mod,
                VariableContext.newInstance(), _ -> rolled.removeFirst());

        assertThat(roll.success()).isEqualTo(success);
        assertThat(roll.level()).isEqualTo(level);
        assertThat(rolled).as("dice left").isEmpty();
    }

    /** RuneQuest's Easy doubles the chance and Hard halves it; D&D's DCs give a target to meet or beat. */
    @ParameterizedTest(name = "{0} {1} {2}: {3} against {4}")
    @CsvSource(delimiter = '|', value = {
            "RuneQuest|Easy|40|80|80|true",
            "RuneQuest|Hard|45|24|23|false",
            "RuneQuest|Easy|90|95|95|true",
            "Dungeons & Dragons 5E|DC 15|4|11|15|true",
            "Dungeons & Dragons 5E|DC 30|4|11|30|false"})
    void aDifficultySetsTheTarget(String system, String difficulty, int value, int die, int target,
                                  boolean success) throws IOException {
        TestRules rules = tests(system);

        DiceNotation.RolledRoll roll = SheetTests.roll(rules, false, value, rules.difficulty(difficulty), 0,
                VariableContext.newInstance(), _ -> die);

        assertThat(roll.parts().getFirst().compared().total()).isEqualTo(target);
        assertThat(roll.success()).isEqualTo(success);
    }
}
