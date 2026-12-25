package se.eris.rrpg.remoterpg.dice;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.dice.DiceNotation.Compared;
import se.eris.rrpg.remoterpg.dice.DiceNotation.RolledPart;
import se.eris.rrpg.remoterpg.dice.DiceNotation.RolledRoll;
import se.eris.rrpg.remoterpg.dice.DiceNotation.RolledTerm;
import se.eris.rrpg.remoterpg.generator.engine.DiceTerm;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.IntUnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DiceNotationTests {

    /** Every die shows its highest side. */
    private static final IntUnaryOperator HIGHEST = sides -> sides;

    /** Dice that come up as given, one after another. */
    private static IntUnaryOperator faces(int... faces) {
        int[] next = {0};
        return _ -> faces[next[0]++];
    }

    private static RolledRoll rollOnce(String notation, int... faces) {
        return DiceNotation.parse(notation).roll(faces(faces)).rolls().getFirst();
    }

    @Nested
    class Reading {

        @ParameterizedTest(name = "{0} rolls at most {1}")
        @CsvSource(delimiter = ';', quoteCharacter = '`', value = {
                "d20; 20",
                "2d6+1; 13",
                "2D6 + 1; 13",
                "3T6-2; 16",
                "1t8; 8",
                "d100; 100",
                "5; 5",
                "-1d4+10; 6",
                "1d6+1d8-2; 12",
                "1T6+1 sb: +T4; 11",
                "1T6+1 sb: 4d6; 31",
                "4d6kh3; 18",
                "2d20kl1+5; 25",
                "5d6cs>=6; 5",
                "2d6*2; 24",
                "(1d6+1)*2; 14",
                "floor(d20 / 3); 6",
                "ndh(1, 2, 20); 20",
                "max(d6, d8) - 1; 7",
                "2d6 ++1; 13",
                "'Attack' d20+5; 25",
        })
        void readsDiceNumbersAndFormulas(String notation, int highest) {
            assertThat(DiceNotation.parse(notation).roll(HIGHEST).rolls()).singleElement()
                    .extracting(RolledRoll::total).isEqualTo(highest);
        }

        @ParameterizedTest(name = "{0} is separate rolls of at most {1}")
        @CsvSource(delimiter = ';', quoteCharacter = '`', value = {
                "d20 d20 d6+1; 20 20 7",
                "2d6 3; 12 3",
                "d4 -1 d6; 3 6",
                "sb: T4 d6; 4 6",
                "1T6+1 sb: +T4; 11",
                "1T6+1 sb: 4d6; 31",
                "2d6*2 d4; 24 4",
                "d20 floor(d6 / 2); 20 3",
                "\"Three d6: \" 3d6 d4; 18 4",
                "d20 >= 15 d6; 1 6",
        })
        void aTermWithoutASignAfterAnotherStartsASeparateRoll(String notation, String highest) {
            assertThat(DiceNotation.parse(notation).roll(HIGHEST).rolls())
                    .extracting(RolledRoll::total)
                    .containsExactly(Arrays.stream(highest.split(" ")).map(Integer::valueOf).toArray(Integer[]::new));
        }

        @Test
        void aSeparateRollStartsWithoutAName() {
            List<List<DiceNotation.Part>> rolls = DiceNotation.parse("sb: T4 d6").rolls();

            assertThat(rolls).hasSize(2);
            assertThat(rolls.get(0)).singleElement().extracting(DiceNotation.Part::label).isEqualTo("sb:");
            assertThat(rolls.get(1)).singleElement().extracting(DiceNotation.Part::label).isNull();
        }

        @Test
        void theDiceLimitCoversAllRolls() {
            assertThatThrownBy(() -> DiceNotation.parse("60d6 60d6"))
                    .hasMessage("Roll at most 100 dice at once");
        }

        @Test
        void aWordStartsANamedPart() {
            List<DiceNotation.Part> parts = DiceNotation.parse("1T6+1 sb: +T4").rolls().getFirst();

            assertThat(parts).extracting(DiceNotation.Part::label).containsExactly(null, "sb:");
            assertThat(parts.getFirst().terms()).containsExactly(
                    new DiceNotation.Term(1, DiceTerm.of(1, 6), 0), new DiceNotation.Term(1, null, 1));
            assertThat(parts.get(1).terms()).containsExactly(new DiceNotation.Term(1, DiceTerm.of(1, 4), 0));
        }

        @ParameterizedTest(name = "{0} is named {1}")
        @CsvSource(delimiter = ';', quoteCharacter = '`', value = {
                "dex: d20+3; dex:",
                "Treudd 3T6-2; Treudd:",
                "\"Three d6: \" 3d6; Three d6:",
                "'Attack roll' d20+5; Attack roll",
                "\"d20\" d20; d20",
                "max: d6; max:",
        })
        void aWordOrATextInQuotesNamesAPart(String notation, String label) {
            assertThat(DiceNotation.parse(notation).rolls().getFirst()).singleElement()
                    .extracting(DiceNotation.Part::label).isEqualTo(label);
        }

        @Test
        void aSumComparedWithAnotherIsATest() {
            DiceNotation.Part part = DiceNotation.parse("d20+5 >= 15").rolls().getFirst().getFirst();

            assertThat(part.terms()).containsExactly(
                    new DiceNotation.Term(1, DiceTerm.of(1, 20), 0), new DiceNotation.Term(1, null, 5));
            assertThat(part.test()).isEqualTo(new DiceNotation.Test(">=", List.of(new DiceNotation.Term(1, null, 15))));
            assertThat(part.formula()).isNull();
        }

        @Test
        void whatIsMoreThanASumIsAFormula() {
            assertThat(DiceNotation.parse("2d6 * 2 d4").rolls()).extracting(roll -> roll.getFirst().formula())
                    .containsExactly(new DiceNotation.Formula("2d6 * 2", false), null);
            assertThat(DiceNotation.parse("d20 >= 10 && d6 > 2").rolls().getFirst().getFirst().formula())
                    .isEqualTo(new DiceNotation.Formula("d20 >= 10 && d6 > 2", true));
        }

        @ParameterizedTest
        @ValueSource(strings = {"", "  ", "2d", "d", "1d0", "0d6", "dx", "2d6+", "2d6, 3", "sb:", "+sb 2",
                "1d1001", "101d6", "60d6+60d6", "1234567", "2d6x", "'open", "\"\" d6", "sb: sb: d6", "4d6kh5", "d1!",
                "$[table]", "d20 >= 15 sb: +2", "floor(", "1 + (2"})
        void rejectsWhatIsNotDice(String notation) {
            assertThatThrownBy(() -> DiceNotation.parse(notation)).isInstanceOf(IllegalArgumentException.class);
        }

        @Test
        void rejectsTooLongText() {
            assertThatThrownBy(() -> DiceNotation.parse("1+".repeat(100) + "1"))
                    .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("200 characters");
        }

        @ParameterizedTest(name = "{0}: {1}")
        @CsvSource(delimiter = ';', quoteCharacter = '`', value = {
                "2d6, 3; Unexpected ','",
                "101d6; Roll at most 100 dice at once",
                "1d1001; Dice must have 1 to 1000 sides",
                "0d6; Roll at least one die",
                "sb: sb: d6; Nothing to roll after 'sb:'",
                "d20 sb:; Nothing to roll after 'sb:'",
                "'open; A text in quotes is never closed",
                "\" \" d6; Write a name between the quotes",
                "d20 >= 15 sb: +2; A test, such as d20 >= 15, cannot be added to other dice",
                "4d6kh5; 4 dice cannot keep 5",
                "$[table]; Tables cannot be rolled here",
        })
        void tellsWhatIsWrong(String notation, String message) {
            assertThatThrownBy(() -> DiceNotation.parse(notation)).hasMessage(message);
        }

        @ParameterizedTest
        @ValueSource(strings = {"d6+9999999999d6", "9999999999d6", "d6 9999999999d6", "d6 >= d6+9999999999d6",
                "50d6+2147483647d6", "sb: 60d6 60d6"})
        void allTheDiceAreCounted_howeverManyAreWritten(String notation) {
            assertThatThrownBy(() -> DiceNotation.parse(notation)).hasMessage("Roll at most 100 dice at once");
        }

        @Test
        void aFunctionThatRollsNoDiceLeavesNoRoomForMore() {
            assertThatThrownBy(() -> DiceNotation.parse("nd(-1000, 6) + 101d6").roll(_ -> 1))
                    .hasMessage("Roll at most 100 dice at once");
            assertThat(DiceNotation.parse("nd(0, 6) + 2d6").roll(_ -> 1).rolls().getFirst().total()).isEqualTo(2);
        }
    }

    @Nested
    class Rolling {

        @Test
        void keepsEveryDieAndWhatEachTermAdds() {
            List<Integer> asked = new ArrayList<>();
            int[] next = {0};
            int[] faces = {2, 5, 3};
            DiceNotation.Result result = DiceNotation.parse("2d6-1d4+3").roll(sides -> {
                asked.add(sides);
                return faces[next[0]++];
            });

            assertThat(asked).containsExactly(6, 6, 4);
            assertThat(result.rolls()).hasSize(1);
            RolledRoll roll = result.rolls().getFirst();
            assertThat(roll.parts()).singleElement().satisfies(part -> {
                assertThat(part.terms()).containsExactly(
                        new RolledTerm(1, 2, 6, List.of(2, 5), 7),
                        new RolledTerm(-1, 1, 4, List.of(3), -3),
                        new RolledTerm(1, 0, 0, List.of(), 3));
                assertThat(part.total()).isEqualTo(7);
                assertThat(part.formula()).isFalse();
            });
            assertThat(roll.total()).isEqualTo(7);
            assertThat(roll.success()).isNull();
            assertThat(roll.text()).isNull();
        }

        @Test
        void totalsEachPart() {
            RolledRoll roll = rollOnce("1T6+1 sb: +T4", 1, 1);

            assertThat(roll.parts()).extracting(RolledPart::total).containsExactly(2, 1);
            assertThat(roll.total()).isEqualTo(3);
        }

        @Test
        void eachSeparateRollHasItsOwnTotal() {
            DiceNotation.Result result = DiceNotation.parse("d20 d20 d6+1").roll(faces(4, 17, 2));

            assertThat(result.rolls()).extracting(RolledRoll::total).containsExactly(4, 17, 3);
        }

        @Test
        void showsTheDiceDropped() {
            RolledRoll roll = rollOnce("4d6kh3", 3, 6, 1, 5);

            assertThat(roll.parts().getFirst().terms()).containsExactly(
                    new RolledTerm(1, 4, 6, List.of(3, 6, 1, 5), 14, List.of(2), List.of(), List.of()));
            assertThat(roll.total()).isEqualTo(14);
        }

        @Test
        void showsAnExplodedDieOneLessAsItCounts() {
            RolledRoll roll = rollOnce("3d6^", 6, 6, 4, 5, 1);

            assertThat(roll.parts().getFirst().terms()).containsExactly(
                    new RolledTerm(1, 3, 6, List.of(5, 5, 4, 5, 1), 20, List.of(), List.of(0, 1), List.of()));
            assertThat(roll.total()).isEqualTo(20);
        }

        @Test
        void showsTheDiceThatSucceed() {
            RolledRoll roll = rollOnce("5d6cs>=6", 6, 3, 6, 1, 2);

            assertThat(roll.parts().getFirst().terms()).containsExactly(
                    new RolledTerm(1, 5, 6, List.of(6, 3, 6, 1, 2), 2, List.of(), List.of(), List.of(0, 2)));
            assertThat(roll.total()).isEqualTo(2);
        }

        @Test
        void aTestOfASumSucceedsOrFails_withWhatItWasComparedWith() {
            RolledRoll hit = rollOnce("d20+5 >= 15", 12);

            assertThat(hit.success()).isTrue();
            assertThat(hit.total()).isOne();
            assertThat(hit.parts()).singleElement().satisfies(part -> {
                assertThat(part.terms()).containsExactly(new RolledTerm(1, 1, 20, List.of(12), 12),
                        new RolledTerm(1, 0, 0, List.of(), 5));
                assertThat(part.total()).isEqualTo(17);
                assertThat(part.compared()).isEqualTo(new Compared(">=", List.of(new RolledTerm(1, 0, 0, List.of(),
                        15)), 15));
            });

            RolledRoll miss = rollOnce("d100 <= 45", 60);
            assertThat(miss.success()).isFalse();
            assertThat(miss.total()).isZero();
        }

        @ParameterizedTest(name = "{0} with {1} and {2}: {3}")
        @CsvSource(delimiter = ';', quoteCharacter = '`', value = {
                "d20 < d20; 3; 9; true", "d6 == 4; 4; 1; true", "d6 != 4; 4; 1; false", "d6 > 4; 4; 1; false",
                "d6 >= 4; 4; 1; true", "d6 <= 3; 4; 1; false"})
        void testsCompareAsWritten(String notation, int first, int second, boolean success) {
            assertThat(rollOnce(notation, first, second).success()).isEqualTo(success);
        }

        @Test
        void aFormulaShowsTheDiceItRolledAndItsValue() {
            RolledRoll roll = rollOnce("2d6*2", 3, 4);

            assertThat(roll.parts()).singleElement().satisfies(part -> {
                assertThat(part.formula()).isTrue();
                assertThat(part.terms()).containsExactly(new RolledTerm(1, 2, 6, List.of(3, 4), 7));
                assertThat(part.total()).isEqualTo(14);
            });
            assertThat(roll.total()).isEqualTo(14);
        }

        @Test
        void aFormulaThatIsATestSucceedsOrFails() {
            RolledRoll roll = rollOnce("d20 >= 10 && d6 > 2", 12, 1);

            assertThat(roll.success()).isFalse();
            assertThat(roll.parts().getFirst().terms()).extracting(RolledTerm::dice)
                    .containsExactly(List.of(12), List.of(1));
        }

        @Test
        void aFormulaMayGiveText_orANumberThatIsNotWhole() {
            RolledRoll text = rollOnce("d20 > 10 ? 'hit' : 'miss'", 15);
            assertThat(text.text()).isEqualTo("hit");
            assertThat(text.success()).isNull();

            assertThat(rollOnce("d6 / 4", 6).text()).isEqualTo("1.5");
        }

        @Test
        void textCannotBeAddedToOtherDice() {
            assertThatThrownBy(() -> DiceNotation.parse("d6 / 4 sb: +1").roll(HIGHEST))
                    .hasMessage("'1.5' is not a whole number to add to other dice");
        }

        @Test
        void aNameInQuotesIsShownAsWritten() {
            RolledRoll roll = rollOnce("\"Three d6: \" 3d6", 3, 4, 5);

            assertThat(roll.parts()).singleElement().extracting(RolledPart::label, RolledPart::total)
                    .containsExactly("Three d6:", 12);
        }

        @ParameterizedTest(name = "{0}: {1}")
        @CsvSource(delimiter = ';', quoteCharacter = '`', value = {
                "d20 / (d4 - 1); Division by zero",
                "$STY + d6; The variable STY is not set",
                "d(2000); Dice must have 1 to 1000 sides",
                "60d6 nd(60, 6); Roll at most 100 dice at once",
        })
        void whatOnlyRollingFindsIsAnErrorThen(String notation, String message) {
            DiceNotation dice = DiceNotation.parse(notation);

            assertThatThrownBy(() -> dice.roll(_ -> 1)).hasMessage(message);
        }

        @Test
        void eachRollCountsItsOwnDice() {
            DiceNotation dice = DiceNotation.parse("40d6 nd(50, 6)");

            dice.roll(HIGHEST);
            assertThat(dice.roll(HIGHEST).rolls()).extracting(RolledRoll::total).containsExactly(240, 300);
        }
    }
}
