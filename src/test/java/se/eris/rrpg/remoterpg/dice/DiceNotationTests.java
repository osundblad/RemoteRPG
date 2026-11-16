package se.eris.rrpg.remoterpg.dice;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.IntUnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DiceNotationTests {

    /** Every die shows its highest side. */
    private static final IntUnaryOperator HIGHEST = sides -> sides;

    @Nested
    class Reading {

        @ParameterizedTest(name = "{0} rolls at most {1}")
        @CsvSource(delimiter = ';', value = {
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
        })
        void readsDiceAndNumbers(String notation, int highest) {
            assertThat(DiceNotation.parse(notation).roll(HIGHEST).rolls()).singleElement()
                    .extracting(DiceNotation.RolledRoll::total).isEqualTo(highest);
        }

        @ParameterizedTest(name = "{0} is separate rolls of at most {1}")
        @CsvSource(delimiter = ';', value = {
                "d20 d20 d6+1; 20 20 7",
                "2d6 3; 12 3",
                "d4 -1 d6; 3 6",
                "sb: T4 d6; 4 6",
                "1T6+1 sb: +T4; 11",
                "1T6+1 sb: 4d6; 31",
        })
        void aTermWithoutASignAfterAnotherStartsASeparateRoll(String notation, String highest) {
            assertThat(DiceNotation.parse(notation).roll(HIGHEST).rolls())
                    .extracting(DiceNotation.RolledRoll::total)
                    .containsExactly(Arrays.stream(highest.split(" ")).map(Integer::valueOf).toArray(Integer[]::new));
        }

        @Test
        void aSeparateRollStartsWithoutAName() {
            List<List<DiceNotation.Part>> rolls = DiceNotation.parse("sb: T4 d6").rolls();

            assertThat(rolls).hasSize(2);
            assertThat(rolls.get(0)).singleElement().extracting(DiceNotation.Part::label).isEqualTo("sb");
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

            assertThat(parts).extracting(DiceNotation.Part::label).containsExactly(null, "sb");
            assertThat(parts.getFirst().terms()).containsExactly(
                    new DiceNotation.Term(1, 1, 6, 0), new DiceNotation.Term(1, 0, 0, 1));
            assertThat(parts.get(1).terms()).containsExactly(new DiceNotation.Term(1, 1, 4, 0));
        }

        @Test
        void wordsWithTheLettersOfDiceAreStillWords() {
            assertThat(DiceNotation.parse("dex: d20+3").rolls().getFirst()).singleElement()
                    .extracting(DiceNotation.Part::label).isEqualTo("dex");
            assertThat(DiceNotation.parse("Treudd 3T6-2").rolls().getFirst()).singleElement()
                    .extracting(DiceNotation.Part::label).isEqualTo("Treudd");
        }

        @ParameterizedTest
        @ValueSource(strings = {"", "  ", "2d", "d", "1d0", "0d6", "dx", "2d6+", "2d6 ++1", "2d6, 3", "sb:", "+sb 2",
                "2d6*2", "(1d6)", "1d1001", "101d6", "60d6+60d6", "1234567", "2d6x"})
        void rejectsWhatIsNotDice(String notation) {
            assertThatThrownBy(() -> DiceNotation.parse(notation)).isInstanceOf(IllegalArgumentException.class);
        }

        @Test
        void rejectsTooLongText() {
            assertThatThrownBy(() -> DiceNotation.parse("1+".repeat(100) + "1"))
                    .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("200 characters");
        }

        @Test
        void tellsWhatIsWrong() {
            assertThatThrownBy(() -> DiceNotation.parse("2d6, 3")).hasMessage("Unexpected ','");
            assertThatThrownBy(() -> DiceNotation.parse("2d6*2")).hasMessage("Unexpected '*'");
            assertThatThrownBy(() -> DiceNotation.parse("101d6")).hasMessage("Roll at most 100 dice at once");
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
            DiceNotation.RolledRoll roll = result.rolls().getFirst();
            assertThat(roll.parts()).singleElement().satisfies(part -> {
                assertThat(part.terms()).containsExactly(
                        new DiceNotation.RolledTerm(1, 2, 6, List.of(2, 5), 7),
                        new DiceNotation.RolledTerm(-1, 1, 4, List.of(3), -3),
                        new DiceNotation.RolledTerm(1, 0, 0, List.of(), 3));
                assertThat(part.total()).isEqualTo(7);
            });
            assertThat(roll.total()).isEqualTo(7);
        }

        @Test
        void totalsEachPart() {
            DiceNotation.Result result = DiceNotation.parse("1T6+1 sb: +T4").roll(sides -> 1);

            DiceNotation.RolledRoll roll = result.rolls().getFirst();
            assertThat(roll.parts()).extracting(DiceNotation.RolledPart::total).containsExactly(2, 1);
            assertThat(roll.total()).isEqualTo(3);
        }

        @Test
        void eachSeparateRollHasItsOwnTotal() {
            int[] faces = {4, 17, 2};
            int[] next = {0};
            DiceNotation.Result result = DiceNotation.parse("d20 d20 d6+1").roll(sides -> faces[next[0]++]);

            assertThat(result.rolls()).extracting(DiceNotation.RolledRoll::total).containsExactly(4, 17, 3);
        }
    }
}
