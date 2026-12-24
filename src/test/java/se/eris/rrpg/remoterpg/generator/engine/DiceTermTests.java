package se.eris.rrpg.remoterpg.generator.engine;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.generator.engine.DiceTerm.Explosion;

import java.util.List;
import java.util.function.IntUnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DiceTermTests {

    /** Dice that come up as given, one after another. */
    private static IntUnaryOperator faces(int... faces) {
        int[] next = {0};
        return _ -> faces[next[0]++];
    }

    private static DiceTerm.Rolled roll(String dice, int... faces) {
        return DiceTerm.read(dice, 0).term().roll(faces(faces));
    }

    @Nested
    class Reading {

        @ParameterizedTest(name = "{0} is {1}")
        @CsvSource(delimiter = '|', value = {
                "d20|1d20", "3d6|3d6", "2T6|2d6", "1t10|1d10", "D8|1d8",
                "4d6kh3|4d6kh3", "4d6k3|4d6kh3", "2d20kl1|2d20kl1", "4d6dl1|4d6dl1", "4d6dh|4d6dh1", "2d20KH|2d20kh1",
                "d6!|1d6!", "d10^|1d10^", "5d6cs>=6|5d6cs>=6", "5d6CS=6|5d6cs=6", "6d10!cs>7|6d10!cs>7",
                "4d6cs<=2kh3|4d6kh3cs<=2", "3d6^kl2|3d6^kl2"})
        void readsDiceAndWhatIsDoneWithThem(String text, String read) {
            assertThat(DiceTerm.read(text, 0).term()).hasToString(read);
        }

        @Test
        void readsFromWhereItIsAskedAndSaysWhereTheDiceEnd() {
            DiceTerm.Read read = DiceTerm.read("1+4d6kh3 x", 2);

            assertThat(read.term()).isEqualTo(new DiceTerm(4, 6, Explosion.NONE, new DiceTerm.Keep(true, false, 3),
                    null));
            assertThat(read.end()).isEqualTo(8);
        }

        @ParameterizedTest
        @ValueSource(strings = {"6", "dex", "d20x", "2dx", "d", "d(6)", "kh3", "d6cs", "Treudd", "d6khx"})
        void whatIsNotDiceIsNull(String text) {
            assertThat(DiceTerm.read(text, 0)).isNull();
        }

        @Test
        void anExclamationMarkBeforeAnEqualsSignIsAComparison() {
            DiceTerm.Read read = DiceTerm.read("d6!=3", 0);

            assertThat(read.term().explode()).isEqualTo(Explosion.NONE);
            assertThat(read.end()).isEqualTo(2);
        }

        @Test
        void numbersTooLargeToBeWholeAreTheLargestWhole() {
            assertThat(DiceTerm.read("99999999999d99999999999", 0).term())
                    .extracting(DiceTerm::count, DiceTerm::sides)
                    .containsExactly(Integer.MAX_VALUE, Integer.MAX_VALUE);
        }

        @Test
        void neverRollsMoreThanAnExpressionMay() {
            assertThat(DiceTerm.read("1000d6", 0).term().roll(_ -> 1).faces()).hasSize(1000);
            assertThatThrownBy(() -> DiceTerm.read("1001d6", 0).term().roll(_ -> 1))
                    .isInstanceOf(IllegalArgumentException.class).hasMessage("At most 1000 dice");
        }

        @ParameterizedTest(name = "{0}: {1}")
        @CsvSource(delimiter = '|', value = {
                "d1!|A die of one side cannot explode",
                "4d6kh5|4 dice cannot keep 5",
                "2d6dl3|2 dice cannot drop 3",
                "d6!!|Dice explode once, with '!' or '^'",
                "d6^!|Dice explode once, with '!' or '^'",
                "4d6kh3dl1|Dice are kept or dropped once, not 'kh3' and 'dl1'",
                "4d6cs>5cs<2|Dice are counted once: 'cs' is written twice"})
        void refusesWhatCannotBeDoneWithTheDice(String text, String message) {
            assertThatThrownBy(() -> DiceTerm.read(text, 0)).hasMessage(message);
        }
    }

    @Nested
    class Rolling {

        @Test
        void addsUpEveryDie() {
            DiceTerm.Rolled rolled = roll("3d6", 2, 5, 3);

            assertThat(rolled.faces()).containsExactly(2, 5, 3);
            assertThat(rolled.dropped()).isEmpty();
            assertThat(rolled.value()).isEqualTo(10);
        }

        @ParameterizedTest(name = "{0} of 5, 1, 6, 3 keeps {1}: {2}")
        @CsvSource(delimiter = '|', value = {
                "4d6kh3|1|14", "4d6kh1|0 1 3|6", "4d6kl2|0 2|4", "4d6dl1|1|14", "4d6dh2|0 2|4", "4d6kh0|0 1 2 3|0",
                "4d6dl4|0 1 2 3|0", "4d6kh4||15"})
        void keepsOrDropsTheHighestOrLowest(String dice, String dropped, int value) {
            DiceTerm.Rolled rolled = roll(dice, 5, 1, 6, 3);

            assertThat(rolled.faces()).containsExactly(5, 1, 6, 3);
            assertThat(rolled.dropped()).containsExactlyElementsOf(dropped == null ? List.of()
                    : java.util.Arrays.stream(dropped.split(" ")).map(Integer::valueOf).toList());
            assertThat(rolled.value()).isEqualTo(value);
        }

        @Test
        void ofDiceThatShowTheSameTheFirstRolledIsTakenFirst() {
            assertThat(roll("3d6kh1", 4, 4, 2).dropped()).containsExactly(1, 2);
            assertThat(roll("3d6dh1", 4, 4, 2).dropped()).containsExactly(0);
        }

        @Test
        void anExplodingDieIsRolledAgainAndAddedAsOftenAsItShowsItsHighest() {
            DiceTerm.Rolled rolled = roll("2d6!", 6, 6, 2, 3);

            assertThat(rolled.faces()).containsExactly(6, 6, 2, 3);
            assertThat(rolled.exploded()).containsExactly(0, 1);
            assertThat(rolled.value()).isEqualTo(17);
        }

        @Test
        void aDieThatExplodesOneLessCountsOneLess() {
            DiceTerm.Rolled rolled = roll("3d6^", 6, 6, 4, 5, 1);

            assertThat(rolled.faces()).containsExactly(5, 5, 4, 5, 1);
            assertThat(rolled.exploded()).containsExactly(0, 1);
            assertThat(rolled.value()).isEqualTo(20);
        }

        @Test
        void explosionsEndAfterAHundredExtraDice() {
            DiceTerm.Rolled rolled = DiceTerm.read("2d6!", 0).term().roll(sides -> sides);

            assertThat(rolled.faces()).hasSize(2 + DiceTerm.MAX_EXPLODED);
            assertThat(rolled.exploded()).hasSize(DiceTerm.MAX_EXPLODED);
            assertThat(rolled.value()).isEqualTo(6 * (2 + DiceTerm.MAX_EXPLODED));
        }

        @Test
        void explodedDiceAreKeptOrDroppedAsAnyOther() {
            DiceTerm.Rolled rolled = roll("2d6!kh1", 6, 1, 3);

            assertThat(rolled.faces()).containsExactly(6, 1, 3);
            assertThat(rolled.dropped()).containsExactly(1, 2);
            assertThat(rolled.value()).isEqualTo(6);
        }

        @ParameterizedTest(name = "{0} of 6, 3, 5, 1, 6 succeeds with {1}")
        @CsvSource(delimiter = '|', value = {
                "5d6cs>=6|0 4", "5d6cs>5|0 4", "5d6cs=6|0 4", "5d6cs<=3|1 3", "5d6cs<3|3", "5d6cs>=5|0 2 4"})
        void countsTheDiceThatSucceed(String dice, String successes) {
            DiceTerm.Rolled rolled = roll(dice, 6, 3, 5, 1, 6);

            List<Integer> expected = java.util.Arrays.stream(successes.split(" ")).map(Integer::valueOf).toList();
            assertThat(rolled.successes()).containsExactlyElementsOf(expected);
            assertThat(rolled.value()).isEqualTo(expected.size());
        }

        @Test
        void countsOnlyTheDiceKept_andTheirExplosions() {
            DiceTerm.Rolled rolled = roll("3d10!kh2cs>=9", 10, 8, 2, 9);

            assertThat(rolled.faces()).containsExactly(10, 8, 2, 9);
            assertThat(rolled.dropped()).containsExactly(1, 2);
            assertThat(rolled.successes()).containsExactly(0, 3);
            assertThat(rolled.value()).isEqualTo(2);
        }
    }
}
