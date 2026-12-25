package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.generator.VariableContext;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Set;
import java.util.function.IntUnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Tests rolled from a sheet: the roll, the target it is judged against, and the levels it may reach. */
class SheetTestsTests {

    /** RuneQuest's levels, as the frontend's preset has them. */
    private static final List<TestRules.Level> RUNEQUEST = List.of(
            new TestRules.Level("Critical", "$roll <= max(1, round($target / 20))", true),
            new TestRules.Level("Special", "$roll <= round($target / 5)", true),
            new TestRules.Level("Fumble", "$roll >= 100 - floor((100 - $target) / 20)", false));

    /** Dice that come up as listed, one after the other. */
    private static IntUnaryOperator dice(int... values) {
        Deque<Integer> left = new ArrayDeque<>();
        for (int v : values) {
            left.add(v);
        }
        return _ -> left.removeFirst();
    }

    private static DiceNotation.RolledRoll roll(TestRules rules, boolean stat, int value, int... dice) {
        return SheetTests.roll(rules, stat, value, VariableContext.newInstance(), dice(dice));
    }

    @Nested
    class TheDefaults {

        @Test
        void aSkillIsRolledUnderWithD100() {
            DiceNotation.RolledRoll result = roll(TestRules.DEFAULT, false, 45, 30);

            assertThat(result.total()).isEqualTo(30);
            assertThat(result.success()).isTrue();
            assertThat(result.level()).isNull();
            DiceNotation.RolledPart part = result.parts().getFirst();
            assertThat(part.terms().getFirst().dice()).containsExactly(30);
            assertThat(part.compared().operator()).isEqualTo("<=");
            assertThat(part.compared().total()).isEqualTo(45);
        }

        @Test
        void aRollOverTheSkillFails() {
            assertThat(roll(TestRules.DEFAULT, false, 45, 46).success()).isFalse();
        }

        @Test
        void aStatIsRolledAgainstFiveTimesItsValue() {
            DiceNotation.RolledRoll result = roll(TestRules.DEFAULT, true, 13, 65);

            assertThat(result.parts().getFirst().compared().total()).isEqualTo(65);
            assertThat(result.success()).isTrue();
        }
    }

    @ParameterizedTest(name = "{1} against 60 is {2}")
    @CsvSource({
            "60, 3, Critical, true",
            "60, 4, Special, true",
            "60, 12, Special, true",
            "60, 13, , true",
            "60, 61, , false",
            "60, 98, Fumble, false",
            "60, 97, , false",
    })
    void theFirstLevelWhoseConditionHoldsIsTheResult(int skill, int die, String level, boolean success) {
        DiceNotation.RolledRoll result = roll(TestRules.DEFAULT.withLevels(RUNEQUEST), false, skill, die);

        assertThat(result.level()).isEqualTo(level);
        assertThat(result.success()).isEqualTo(success);
    }

    @Test
    void aLevelWithoutASuccessLeavesTheComparisonsSuccess() {
        TestRules rules = TestRules.DEFAULT.withLevels(List.of(new TestRules.Level("Close", "$roll == $target", null)));

        DiceNotation.RolledRoll result = roll(rules, false, 40, 40);

        assertThat(result.level()).isEqualTo("Close");
        assertThat(result.success()).isTrue();
    }

    @Test
    void atLeastTheTargetSucceedsWhenTheRulesSaySo() {
        TestRules rules = new TestRules("d20 + $value", "15", "d20", "", TestRules.Compare.AT_LEAST, null);

        DiceNotation.RolledRoll result = roll(rules, false, 4, 11);

        assertThat(result.total()).isEqualTo(15);
        assertThat(result.success()).isTrue();
        assertThat(result.parts().getFirst().compared().operator()).isEqualTo(">=");
    }

    @Nested
    class Difficulties {

        private final TestRules rules = new TestRules("1T20", "$value + $mod", "1T20", "$value",
                TestRules.Compare.AT_MOST, null, List.of(
                new TestRules.Difficulty("Normal", "", null),
                new TestRules.Difficulty("Svår", "floor($value / 2) + $mod", null),
                new TestRules.Difficulty("Kritisk", "", new TestRules.Check("1T20", "1"))));

        private DiceNotation.RolledRoll roll(String difficulty, int mod, int value, int... dice) {
            return SheetTests.roll(rules, false, value, rules.difficulty(difficulty), mod,
                    VariableContext.newInstance(), dice(dice));
        }

        @Test
        void theFirstIsUsedUnlessAnotherIsChosen_withTheTargetsAsTheySay() {
            assertThat(rules.difficulty(null).name()).isEqualTo("Normal");
            DiceNotation.RolledRoll result = roll(null, 0, 13, 13);

            assertThat(result.parts()).hasSize(1);
            assertThat(result.parts().getFirst().compared().total()).isEqualTo(13);
            assertThat(result.success()).isTrue();
        }

        @Test
        void aHarderOneJudgesAgainstItsOwnTarget_readingTheModifier() {
            DiceNotation.RolledRoll result = roll("svår", -2, 13, 5);

            // floor(13 / 2) - 2
            assertThat(result.parts().getFirst().compared().total()).isEqualTo(4);
            assertThat(result.success()).isFalse();
        }

        @Test
        void theModifierIsWhereTheFormulasPutIt() {
            assertThat(roll("Normal", 3, 13, 16).success()).isTrue();
        }

        @Test
        void whatMustBeRolledFirstFailsTheTestWithoutRollingIt() {
            DiceNotation.RolledRoll result = roll("Kritisk", 0, 13, 7);

            assertThat(result.success()).isFalse();
            assertThat(result.level()).isNull();
            assertThat(result.parts()).singleElement().satisfies(part -> {
                assertThat(part.label()).isEqualTo("Kritisk");
                assertThat(part.total()).isEqualTo(7);
                assertThat(part.compared().total()).isEqualTo(1);
            });
        }

        @Test
        void whenWhatIsRolledFirstSucceeds_theTestIsRolledAfterIt() {
            DiceNotation.RolledRoll result = roll("Kritisk", 0, 13, 1, 9);

            assertThat(result.success()).isTrue();
            assertThat(result.total()).isEqualTo(9);
            assertThat(result.parts()).extracting(DiceNotation.RolledPart::label).containsExactly("Kritisk", null);
        }

        @Test
        void anUnknownOneIsRefused_andRulesWithoutAnyHaveNone() {
            assertThatThrownBy(() -> rules.difficulty("Lätt")).hasMessage("There is no difficulty Lätt");
            assertThat(TestRules.DEFAULT.difficulty(null)).isNull();
        }
    }

    @Nested
    class Confirmations {

        /** Drakar och Demoner Expert's perfect roll and fumble between 1 and 19, and a 1 or 20 that always decides. */
        private final TestRules rules = TestRules.DEFAULT.withSkillRoll("1T20").withSkillTarget("$value")
                .withLevels(List.of(
                        new TestRules.Level("Perfekt", "$roll == 1", true, new TestRules.Check("1T20", "$value"),
                                TestRules.ConfirmedBy.SUCCESS),
                        new TestRules.Level("Fummel", "$roll == 20", false, new TestRules.Check("1T20", "$value"),
                                TestRules.ConfirmedBy.FAILURE),
                        new TestRules.Level("", "$roll == 20 && $value >= 1", false)));

        @Test
        void aConfirmedLevelIsTheResult_itsRollShownAfterTheTest() {
            DiceNotation.RolledRoll result = roll(rules, false, 13, 1, 5);

            assertThat(result.level()).isEqualTo("Perfekt");
            assertThat(result.success()).isTrue();
            assertThat(result.total()).isEqualTo(1);
            assertThat(result.parts()).extracting(DiceNotation.RolledPart::label).containsExactly(null, "Perfekt");
            assertThat(result.parts().get(1).compared().total()).isEqualTo(13);
        }

        @Test
        void anUnconfirmedLevelLetsTheNextLevelsBeTried_stillShowingItsRoll() {
            DiceNotation.RolledRoll perfect = roll(rules, false, 13, 1, 15);
            assertThat(perfect.level()).isNull();
            assertThat(perfect.success()).isTrue();
            assertThat(perfect.parts()).hasSize(2);

            // A 20 whose confirmation succeeds is no fumble, but the unnamed level still fails it.
            DiceNotation.RolledRoll twenty = roll(rules, false, 25, 20, 5);
            assertThat(twenty.level()).isNull();
            assertThat(twenty.success()).isFalse();
        }

        @Test
        void aFumbleIsConfirmedByAFailure() {
            DiceNotation.RolledRoll result = roll(rules, false, 13, 20, 15);

            assertThat(result.level()).isEqualTo("Fummel");
            assertThat(result.success()).isFalse();
        }

        @Test
        void theConfirmationReadsTheRollAndTheTarget() {
            TestRules reading = TestRules.DEFAULT.withSkillRoll("1T20").withLevels(List.of(new TestRules.Level(
                    "Perfekt", "$roll == 2", true, new TestRules.Check("1T20", "$target - 20 + $roll - 2"), null)));

            assertThat(roll(reading, false, 22, 2, 2).level()).isEqualTo("Perfekt");
            assertThat(roll(reading, false, 22, 2, 3).level()).isNull();
        }
    }

    @Nested
    class Validation_ofTheNewOptions {

        private final Set<String> names = Set.of("STY");

        private TestRules withDifficulties(TestRules.Difficulty... difficulties) {
            return TestRules.DEFAULT.withDifficulties(List.of(difficulties));
        }

        @Test
        void aDifficultyNeedsANameOfItsOwn() {
            assertThatThrownBy(() -> SheetTests.validate(withDifficulties(new TestRules.Difficulty(" ", "", null)),
                    names)).hasMessage("Every difficulty needs a name");
            assertThatThrownBy(() -> SheetTests.validate(withDifficulties(new TestRules.Difficulty("Svår", "", null),
                    new TestRules.Difficulty("SVÅR", "", null)), names))
                    .hasMessage("There are two difficulties called SVÅR");
            assertThatThrownBy(() -> SheetTests.validate(withDifficulties(
                    new TestRules.Difficulty("x".repeat(TestRules.MAX_LEVEL_NAME + 1), "", null)), names))
                    .hasMessage("A difficulty's name can be at most 40 characters");
        }

        @Test
        void aRollHasAtMostAHundredDice() {
            assertThatThrownBy(() -> SheetTests.validate(withDifficulties(new TestRules.Difficulty("Kritisk", "",
                    new TestRules.Check("50d6 + 51d6", "1"))), names))
                    .hasMessage("The difficulty Kritisk's first roll: Roll at most 100 dice at once");
        }

        @Test
        void atMostTenDifficulties() {
            TestRules.Difficulty[] eleven = java.util.stream.IntStream.range(0, TestRules.MAX_DIFFICULTIES + 1)
                    .mapToObj(i -> new TestRules.Difficulty("D" + i, "", null))
                    .toArray(TestRules.Difficulty[]::new);
            assertThatThrownBy(() -> SheetTests.validate(withDifficulties(eleven), names))
                    .hasMessage("Tests have at most 10 difficulties");
        }

        @Test
        void aDifficultysTargetReadsTheTestsTarget_butItsFirstRollDoesNot() {
            SheetTests.validate(withDifficulties(new TestRules.Difficulty("Lätt", "$target * 2 + $mod + $STY", null)),
                    names);
            assertThatThrownBy(() -> SheetTests.validate(withDifficulties(new TestRules.Difficulty("Kritisk", "",
                    new TestRules.Check("1T20", "$target"))), names))
                    .hasMessage("The difficulty Kritisk's first roll's target: there is no stat, attribute or "
                            + "derived value target");
            assertThatThrownBy(() -> SheetTests.validate(withDifficulties(new TestRules.Difficulty("Kritisk", "",
                    new TestRules.Check("", "1"))), names))
                    .hasMessage("The difficulty Kritisk's first roll needs a roll and a target");
        }

        @Test
        void aConfirmationReadsWhatTheLevelsRead() {
            TestRules.Level level = new TestRules.Level("Perfekt", "$roll == 1", true,
                    new TestRules.Check("1T20", "$value - $roll + $mod"), TestRules.ConfirmedBy.SUCCESS);
            SheetTests.validate(TestRules.DEFAULT.withLevels(List.of(level)), names);
            TestRules.Level wrong = new TestRules.Level("Perfekt", "$roll == 1", true,
                    new TestRules.Check("1T20 + $LUCK", "$value"), null);
            assertThatThrownBy(() -> SheetTests.validate(TestRules.DEFAULT.withLevels(List.of(wrong)), names))
                    .hasMessage("The level Perfekt's confirmation: there is no stat, attribute or derived value LUCK");
        }
    }

    @Nested
    class WithoutATarget {

        private final TestRules dnd = new TestRules("d20 + $value", "", "d20 + floor(($value - 10) / 2)", "",
                TestRules.Compare.AT_LEAST, List.of(new TestRules.Level("Natural 20", "$dice == 20", null),
                new TestRules.Level("Natural 1", "$dice == 1", null)));

        @Test
        void theTotalIsWhatItSaysWithNoSuccess() {
            DiceNotation.RolledRoll result = roll(dnd, false, 5, 12);

            assertThat(result.total()).isEqualTo(17);
            assertThat(result.success()).isNull();
            assertThat(result.parts().getFirst().compared()).isNull();
            assertThat(result.parts().getFirst().terms()).extracting(DiceNotation.RolledTerm::value)
                    .containsExactly(12, 5);
        }

        @Test
        void aLevelReadsTheDiceWithoutWhatTheFormulaAdded() {
            assertThat(roll(dnd, false, 5, 20).level()).isEqualTo("Natural 20");
            assertThat(roll(dnd, true, 14, 1).level()).isEqualTo("Natural 1");
            assertThat(roll(dnd, true, 14, 1).total()).isEqualTo(3);
        }
    }

    @Test
    void theRollReadsTheSheet() {
        VariableContext sheet = VariableContext.newInstance();
        sheet.put("STR", 16.0);
        TestRules rules = TestRules.DEFAULT.withSkillRoll("d20 + floor($STR / 4)");

        DiceNotation.RolledRoll result = SheetTests.roll(rules, false, 10, sheet, dice(3));

        assertThat(result.total()).isEqualTo(7);
    }

    @Test
    void aRollThatIsNotANumberIsRefused() {
        TestRules rules = TestRules.DEFAULT.withSkillRoll("'high'");

        assertThatThrownBy(() -> roll(rules, false, 10, 1)).isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("The roll gives 'high'");
    }

    @Nested
    class Validation {

        private final Set<String> names = Set.of("STR", "DEX", "Damage_bonus");

        @Test
        void theDefaultsAndRuneQuestsLevelsPass() {
            SheetTests.validate(TestRules.DEFAULT, names);
            SheetTests.validate(TestRules.DEFAULT.withLevels(RUNEQUEST), names);
        }

        @Test
        void aFormulaMayReadTheSheetAndTheValue() {
            SheetTests.validate(TestRules.DEFAULT.withSkillRoll("d20 + $DEX + $Damage_bonus")
                    .withStatTarget("$value * 3"), names);
        }

        @Test
        void aFormulaReadingWhatTheSheetsLackIsRefused() {
            assertThatThrownBy(() -> SheetTests.validate(TestRules.DEFAULT.withSkillRoll("d100 + $LUCK"), names))
                    .hasMessage("The skill roll: there is no stat, attribute or derived value LUCK");
        }

        @Test
        void onlyALevelReadsTheRoll() {
            assertThatThrownBy(() -> SheetTests.validate(TestRules.DEFAULT.withStatTarget("$roll"), names))
                    .hasMessage("The stat target: there is no stat, attribute or derived value roll");
        }

        @Test
        void aLevelNeedsANameUnlessItDecidesTheSuccess_andACondition() {
            assertThatThrownBy(() -> SheetTests.validate(TestRules.DEFAULT.withLevels(
                    List.of(new TestRules.Level(" ", "$roll == 1", null))), names))
                    .hasMessage("A level without a name must say whether the roll succeeds");
            SheetTests.validate(TestRules.DEFAULT.withLevels(List.of(new TestRules.Level(" ", "$roll == 1", true))),
                    names);
            assertThatThrownBy(() -> SheetTests.validate(TestRules.DEFAULT.withLevels(
                    List.of(new TestRules.Level("Critical", "", true))), names))
                    .hasMessage("The level Critical needs a condition");
        }

        @Test
        void tooManyLevelsOrTooLongANameAreRefused() {
            List<TestRules.Level> eleven = java.util.stream.IntStream.range(0, TestRules.MAX_LEVELS + 1)
                    .mapToObj(i -> new TestRules.Level("L" + i, "$roll == " + i, true)).toList();
            assertThatThrownBy(() -> SheetTests.validate(TestRules.DEFAULT.withLevels(eleven), names))
                    .hasMessage("Tests have at most 10 levels");
            assertThatThrownBy(() -> SheetTests.validate(TestRules.DEFAULT.withLevels(List.of(
                    new TestRules.Level("x".repeat(TestRules.MAX_LEVEL_NAME + 1), "$roll == 1", true))), names))
                    .hasMessage("A level's name can be at most 40 characters");
        }

        @Test
        void aFormulaThatIsNotANumberIsRefused() {
            assertThatThrownBy(() -> SheetTests.validate(TestRules.DEFAULT.withSkillRoll("'x'"), names))
                    .hasMessage("The skill roll gives 'x', which is not a number");
        }
    }

    @Test
    void missingOptionsGetTheirDefaults() {
        TestRules rules = new TestRules(" ", null, null, "  ", null, null);

        assertThat(rules.skillRoll()).isEqualTo("d100");
        assertThat(rules.skillTarget()).isEqualTo("$value");
        assertThat(rules.statTarget()).isEmpty();
        assertThat(rules.compare()).isEqualTo(TestRules.Compare.AT_MOST);
        assertThat(rules.levels()).isEmpty();
        assertThat(rules.difficulties()).isEmpty();
        assertThat(new TestRules.Level("Perfekt", "$roll == 1", true).confirmedBy())
                .isEqualTo(TestRules.ConfirmedBy.SUCCESS);
    }
}
