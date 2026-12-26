package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.List;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class FogGridTests {

    @Test
    void roundTripsThroughBytes() {
        FogGrid grid = FogGrid.empty(0, 0, 2100, 1400);
        grid.addPolygon(Visibility.polygon(300, 300, 140, List.of()), 300, 300, 140);

        FogGrid copy = FogGrid.fromBytes(0, 0, 2100, 1400, grid.toBytes());

        assertThat(copy.cardinality()).isEqualTo(grid.cardinality()).isPositive();
        assertThat(copy.at(300, 300)).isTrue();
        assertThat(copy.at(1500, 1000)).isFalse();
    }

    /** On a grid of 14-pixel cells with one set, at column 10 and row 3 (x 140 to 154, y 42 to 56). */
    @Test
    void aLineFindsASetCellItRunsThrough_atPointsAboutACellApart_bothEndsToo_movedByTheOffset() {
        FogGrid grid = FogGrid.empty(0, 0, 700, 700);
        grid.addPolygon(new double[]{140, 42, 154, 42, 154, 56, 140, 56}, 147, 49, 100);
        assertThat(grid.cardinality()).isOne();

        assertThat(grid.anyAlong(0, 49, 300, 49, 0, 0)).as("across it").isTrue();
        assertThat(grid.anyAlong(147, 49, 147, 49, 0, 0)).as("a line of no length, on it").isTrue();
        assertThat(grid.anyAlong(147, 49, 300, 49, 0, 0)).as("starting in it").isTrue();
        assertThat(grid.anyAlong(0, 49, 147, 49, 0, 0)).as("ending in it").isTrue();
        assertThat(grid.anyAlong(0, 49, 100, 49, 0, 0)).as("short of it").isFalse();
        assertThat(grid.anyAlong(0, 20, 300, 20, 0, 0)).as("above it").isFalse();
        assertThat(grid.anyAlong(0, 20, 300, 20, 0, 29)).as("above it, moved onto it").isTrue();
    }

    /** A lamp a pixel left of a wall at 105 px, and the middle of its cell, 98 to 112 px, a hair right of what it lights. */
    @Test
    void aLampLightsNotItsOwnCellWhenTheMiddleIsBehindAWall_andTheEyeSeesIt() {
        double[] leftOfTheWall = {0, 0, 104.5, 0, 104.5, 200, 0, 200};
        FogGrid lit = FogGrid.empty(0, 0, 210, 210);
        lit.addLit(leftOfTheWall, 104, 105, 70);
        FogGrid seen = FogGrid.empty(0, 0, 210, 210);
        seen.addPolygon(leftOfTheWall, 104, 105, 70);

        assertThat(lit.at(104, 105)).isFalse();
        assertThat(lit.at(90, 105)).isTrue();
        assertThat(seen.at(104, 105)).isTrue();
    }

    @Test
    void theMiddleOfACellIsThatOfEveryPointInIt_andOutsideTheBoardAsIfThereWereCells() {
        FogGrid grid = FogGrid.empty(-70, 140, 700, 700);

        assertThat(grid.middleOf(-70, 140)).containsExactly(-63, 147);
        assertThat(grid.middleOf(-56.1, 153.9)).containsExactly(-63, 147);
        assertThat(grid.middleOf(-71, 139)).containsExactly(-77, 133);
    }

    @Test
    void aCellIsBesideAPointWhenItsMiddleIsNear_onTheBoardOrNot() {
        FogGrid grid = FogGrid.empty(0, 0, 210, 210);
        assertThat(grid.anyBeside(105, 105, 28)).isFalse();
        grid.addLit(new double[]{98, 98, 112, 98, 112, 112, 98, 112}, 105, 105, 10); // one cell, its middle at 105

        assertThat(grid.anyBeside(105, 105, 28)).isTrue();
        assertThat(grid.anyBeside(77, 105, 28)).isTrue();
        assertThat(grid.anyBeside(76, 105, 28)).isFalse();
        assertThat(grid.anyBeside(85, 85, 28)).as("within two cells each way, but further off").isFalse();
        assertThat(grid.anyBeside(-500, 105, 28)).isFalse();
        assertThat(grid.anyBeside(105, 5000, 28)).isFalse();
    }

    /** Two cells set, at column 10 and row 3 and at column 12 and row 4, on a board that starts at (-70, 140). */
    @Test
    void aPatchIsTheSetCellsInTheSmallestBoxThatHoldsThem() {
        FogGrid grid = FogGrid.empty(-70, 140, 700, 700);
        assertThat(grid.patch()).as("nothing set").isNull();
        grid.addPolygon(new double[]{70, 182, 84, 182, 84, 196, 70, 196}, 77, 189, 100);
        grid.addPolygon(new double[]{98, 196, 112, 196, 112, 210, 98, 210}, 105, 203, 100);
        assertThat(grid.cardinality()).isEqualTo(2);

        FogGrid.Patch patch = grid.patch();

        assertThat(patch).isNotNull();
        assertThat(patch.left()).isEqualTo(70);
        assertThat(patch.top()).isEqualTo(182);
        assertThat(patch.cell()).isEqualTo(14);
        assertThat(patch.cols()).isEqualTo(3);
        assertThat(patch.rows()).isEqualTo(2);
        assertThat(patch.bits().stream()).containsExactly(0, 5);
        assertThat(patch.toRuns()).as("four bytes against one").isNull();
        assertThat(patch.toBase64()).isEqualTo("IQ==");
    }

    /** Boards narrower and wider than the 64 cells that are moved at once. */
    @ParameterizedTest
    @ValueSource(ints = {14, 700, 896, 910, 1792, 2500, 40_000})
    void aPatchHasTheCellsOfItsBox_andAddedToAnEmptyGridGivesThemBack(int width) {
        Random random = new Random(width);
        for (int i = 0; i < 40; i++) {
            FogGrid grid = FogGrid.empty(-70, 140, width, 700);
            BitSet some = new BitSet();
            for (int cells = 1 + random.nextInt(40); cells > 0; cells--) {
                some.set(random.nextInt(grid.cols() * grid.rows()));
            }
            grid = FogGrid.fromBytes(-70, 140, width, 700, some.toByteArray());
            FogGrid.Patch patch = grid.patch();
            assertThat(patch).isNotNull();

            int col = (patch.left() + 70) / grid.cell();
            int row = (patch.top() - 140) / grid.cell();
            BitSet expected = new BitSet();
            for (int at = 0; at < patch.cols() * patch.rows(); at++) {
                expected.set(at, grid.get(col + at % patch.cols(), row + at / patch.cols()));
            }
            assertThat(patch.bits()).isEqualTo(expected);
            assertThat(expected.cardinality()).as("none outside the box").isEqualTo(grid.cardinality());

            FogGrid again = grid.emptied();
            again.add(patch);
            assertThat(again.toBytes()).isEqualTo(grid.toBytes());
        }
    }

    @Test
    void aPatchIsAddedToWhatIsSet_andOneWithoutCellsAddsNothing() {
        FogGrid grid = FogGrid.empty(0, 0, 700, 700);
        grid.addPolygon(new double[]{140, 140, 280, 140, 280, 280, 140, 280}, 210, 210, 300);
        FogGrid other = grid.emptied();
        other.addPolygon(new double[]{420, 420, 560, 420, 560, 560, 420, 560}, 490, 490, 300);

        grid.add(other.patch());
        assertThat(grid.cardinality()).isEqualTo(200);
        assertThat(grid.at(210, 210)).isTrue();
        assertThat(grid.at(490, 490)).isTrue();

        grid.add(FogGrid.Patch.NONE);
        assertThat(grid.cardinality()).isEqualTo(200);
    }

    @ParameterizedTest
    @CsvSource({"-140, -70, 2000, 2000", "280, 280, 700, 700", "-5, 0, 700, 700", "0, 3, 700, 700",
            "0, 0, 40000, 40000", "0, 0, 420, 700", "0, 0, 700, 420"})
    void aPatchOfAnotherBoardIsNotAdded(int left, int top, int width, int height) {
        FogGrid room = FogGrid.empty(0, 0, 700, 700);
        room.addPolygon(new double[]{140, 140, 560, 140, 560, 560, 140, 560}, 350, 350, 1000);
        FogGrid.Patch patch = room.patch();
        FogGrid board = FogGrid.empty(left, top, width, height);

        assertThat(board.sameCells(room)).isFalse();
        if (left == -140) {
            board.add(patch); // its cells are cells of this board too, which goes on past them
            assertThat(board.cardinality()).isEqualTo(room.cardinality());
        } else {
            assertThatThrownBy(() -> board.add(patch)).isInstanceOf(IllegalArgumentException.class);
        }
    }

    @Test
    void movingToTheBoardOfAnotherGridIsAsMovingToThatBoard() {
        FogGrid room = FogGrid.empty(0, 0, 14_000, 14_000);
        room.addPolygon(new double[]{0, 0, 1000, 0, 1000, 1000, 0, 1000}, 500, 500, 5000);
        FogGrid small = FogGrid.empty(-14, 28, 700, 700);
        small.addPolygon(new double[]{0, 0, 100, 0, 100, 100, 0, 100}, 50, 50, 500);

        FogGrid moved = room.movedTo(small);

        assertThat(moved.sameCells(small)).isTrue();
        assertThat(moved.cardinality()).isPositive();
        assertThat(moved.toBytes()).as("nothing of what was set in the other")
                .isEqualTo(room.movedTo(-14, 28, 700, 700).toBytes());
    }

    /** As the browser reads them: {@code fog-mask.spec.ts} has the same runs. */
    @Test
    void theRunsOfAPatchAreHowMuchLongerEachIsThanTheOneTwoBefore() {
        BitSet bits = new BitSet();
        bits.set(300, 400);
        bits.set(402);
        FogGrid.Patch patch = new FogGrid.Patch(0, 0, 14, 500, 1, bits);

        // Runs of 300, 100, 2 and 1: 300, 100, -298 and -99, as 600, 200, 595 and 197.
        assertThat(patch.toRuns()).isEqualTo("2ATIAdMExQE=");
        assertThat(PatchRuns.cellsOf(patch.toRuns())).isEqualTo(bits);
    }

    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8})
    void theRunsOfAPatchTellItsCells(long seed) {
        Random random = new Random(seed);
        BitSet bits = new BitSet();
        int cols = 1 + random.nextInt(300);
        for (int at = random.nextInt(3); at < cols * 60; at += 1 + random.nextInt(200)) {
            int end = at + 1 + random.nextInt(seed % 2 == 0 ? 3 : 400);
            bits.set(at, end);
            at = end;
        }

        assertThat(PatchRuns.cellsOf(new FogGrid.Patch(0, 0, 14, cols, bits.length() / cols + 1, bits).toRuns()))
                .isEqualTo(bits);
    }

    @Test
    void whatAFarReachingLampLightsIsShortToWrite() {
        FogGrid grid = FogGrid.empty(0, 0, 4400, 4400);
        grid.addLit(Visibility.polygon(2200, 2200, 2100, List.of()), 2200, 2200, 2100);

        FogGrid.Patch patch = grid.patch();

        assertThat(patch).isNotNull();
        assertThat(patch.bits().toByteArray()).hasSizeGreaterThan(10_000);
        assertThat(patch.toRuns()).hasSizeLessThan(1_000);
    }

    /** Every other cell: a byte for every cell, against a bit, and Base64 makes both up to three bytes. */
    @ParameterizedTest
    @CsvSource({"1, true", "2, false", "12, false", "50000, false"})
    void runsLongerThanTheBitsAreGivenUp(int count, boolean written) {
        BitSet bits = new BitSet();
        for (int i = 0; i < count; i++) {
            bits.set(2 * i);
        }
        FogGrid.Patch patch = new FogGrid.Patch(0, 0, 14, 2 * count, 1, bits);

        String runs = patch.toRuns();

        assertThat(runs != null).isEqualTo(written);
        if (runs != null) {
            assertThat(runs).hasSizeLessThanOrEqualTo(patch.toBase64().length());
            assertThat(PatchRuns.cellsOf(runs)).isEqualTo(bits);
        }
    }

    @Test
    void outsideTheBoardIsNeverSet() {
        FogGrid grid = FogGrid.empty(0, 0, 500, 500);
        grid.addPolygon(Visibility.polygon(10, 10, 200, List.of()), 10, 10, 200);

        assertThat(grid.at(-5, 10)).isFalse();
        assertThat(grid.at(10, 9999)).isFalse();
    }

    @Test
    void exploredAccumulatesWithOr() {
        FogGrid explored = FogGrid.empty(0, 0, 1000, 1000);
        FogGrid first = FogGrid.empty(0, 0, 1000, 1000);
        first.addPolygon(Visibility.polygon(200, 200, 100, List.of()), 200, 200, 100);
        FogGrid second = FogGrid.empty(0, 0, 1000, 1000);
        second.addPolygon(Visibility.polygon(800, 800, 100, List.of()), 800, 800, 100);

        explored.or(first);
        explored.or(second);

        assertThat(explored.at(200, 200)).isTrue();
        assertThat(explored.at(800, 800)).isTrue();
        assertThat(explored.at(500, 500)).isFalse();
    }

    @Test
    void aGridCanStartLeftOfAndAboveTheOriginalCorner() {
        FogGrid grid = FogGrid.empty(-140, -70, 1000, 1000);
        grid.addPolygon(Visibility.polygon(-100, -50, 30, List.of()), -100, -50, 30);

        assertThat(grid.at(-100, -50)).isTrue();
        assertThat(grid.at(-141, -50)).isFalse();
        assertThat(grid.at(500, 500)).isFalse();
    }

    @Test
    void movingToALargerBoardKeepsEveryCellExactly() {
        FogGrid grid = FogGrid.empty(0, 0, 2100, 1400);
        grid.addPolygon(Visibility.polygon(300, 300, 140, List.of()), 300, 300, 140);
        grid.addPolygon(Visibility.polygon(2090, 1390, 30, List.of()), 2090, 1390, 30);

        FogGrid moved = grid.movedTo(-210, -140, 2100 + 420, 1400 + 280);

        assertThat(moved.cell()).isEqualTo(grid.cell());
        assertThat(moved.cardinality()).isEqualTo(grid.cardinality());
        assertThat(moved.at(300, 300)).isTrue();
        assertThat(moved.at(2090, 1390)).isTrue();
        assertThat(moved.at(-100, -100)).isFalse();
    }

    @Test
    void movingToABoardWithLargerCellsSetsOnlyWhatWasSetAllOver() {
        FogGrid grid = FogGrid.empty(0, 0, 3500, 3500);
        grid.addPolygon(Visibility.polygon(1015, 1015, 840, List.of()), 1015, 1015, 840);

        FogGrid moved = grid.movedTo(0, 0, 14_000, 14_000);

        assertThat(moved.cell()).isGreaterThan(grid.cell());
        assertThat(moved.at(1015, 1015)).isTrue();
        assertNothingNewIsSet(grid, moved, 3500);
    }

    @Test
    void movingByPartOfACellSetsOnlyWhatWasSetAllOver() {
        FogGrid grid = FogGrid.empty(0, 0, 2100, 1400);
        grid.addPolygon(Visibility.polygon(700, 700, 300, List.of()), 700, 700, 300);

        FogGrid moved = grid.movedTo(-5, -9, 2100 + 70, 1400 + 70);

        assertThat(moved.cell()).isEqualTo(grid.cell());
        assertThat(moved.at(700, 700)).isTrue();
        assertThat(moved.cardinality()).isLessThan(grid.cardinality());
        assertNothingNewIsSet(grid, moved, 2100);
    }

    @Test
    void aCellPartlyPastTheOldBoardIsNotSet() {
        FogGrid grid = FogGrid.empty(0, 0, 140, 140);
        grid.addPolygon(Visibility.polygon(70, 70, 200, List.of()), 70, 70, 200);
        assertThat(grid.cardinality()).isEqualTo(grid.cols() * grid.rows());

        FogGrid moved = grid.movedTo(-7, 0, 147, 140);

        assertThat(moved.at(-7, 70)).isFalse(); // half of it was off the board
        assertThat(moved.at(30, 70)).isTrue();
    }

    /**
     * A wall at x 120 cuts a cell of 47 px (94 to 140) whose center, at 117.5, was seen; the small cells beyond the
     * wall, their centers inside the room there, stay unexplored. Only the small cells that hold a seen center are
     * set: here the one from 112 to 126, at x 117.5, and those at x 23.5 and 70.5 in every row of 47 px.
     */
    @Test
    void movingToABoardWithSmallerCellsSetsOnlyTheCellsHoldingASeenCenter() {
        FogGrid grid = FogGrid.empty(0, 0, 14_000, 14_000);
        grid.addPolygon(new double[]{0, 0, 120, 0, 120, 3500, 0, 3500}, 60, 1750, 5_000);
        double[] beyond = {120, 1000, 1500, 1000, 1500, 2000, 120, 2000};
        double[] across = {30, 1000, 1500, 1000, 1500, 2000, 30, 2000};
        assertThat(grid.cell()).isEqualTo(47);
        assertThat(grid.at(133, 1500)).isTrue(); // the cut cell
        assertThat(grid.touches(beyond)).isFalse();

        FogGrid moved = grid.movedTo(0, 0, 3500, 3500);

        assertThat(moved.cell()).isEqualTo(FogGrid.BASE_CELL);
        assertThat(moved.touches(beyond)).isFalse();
        assertThat(moved.touches(across)).isTrue();
        assertThat(moved.at(117.5, 1762.5)).isTrue();
        assertThat(moved.at(75, 1762.5)).isTrue();
        assertThat(moved.at(60, 1762.5)).isFalse(); // no seen center in it
        assertThat(moved.at(75, 1740)).isFalse();
        assertThat(moved.cardinality()).isEqualTo(grid.cardinality());
        assertNothingNewIsSet(grid, moved, 3500);
    }

    /**
     * A passage from x 120 to 160, narrower than a cell of 47 px, between two rooms seen from y 600 to 2400: no seen
     * center lies in it, so its floor is not known, and shrinking the cells sets none of its small cells either, though
     * the coarse cells on both sides of it are set.
     */
    @Test
    void shrinkingRevealsNoFloorOfAPassageBetweenTwoSeenRooms() {
        FogGrid grid = FogGrid.empty(0, 0, 14_000, 14_000);
        grid.addPolygon(new double[]{0, 600, 120, 600, 120, 2400, 0, 2400}, 60, 1500, 5_000);
        grid.addPolygon(new double[]{160, 600, 600, 600, 600, 2400, 160, 2400}, 400, 1500, 5_000);
        double[] passage = {120, 500, 160, 500, 160, 2500, 120, 2500};
        assertThat(grid.cell()).isEqualTo(47);
        assertThat(grid.at(117.5, 1500)).isTrue();
        assertThat(grid.at(164.5, 1500)).isTrue();
        assertThat(grid.touches(passage)).isFalse();

        FogGrid moved = grid.movedTo(0, 0, 3500, 3500);

        assertThat(moved.touches(passage)).isFalse();
        assertThat(moved.at(140, 1500)).isFalse();
    }

    /**
     * Cells that shrink less than to half (47 to 37 px): the new cell holding a seen center at x 70.5 (37 to 74) also
     * covers the unseen old cell left of 47, and its center, 55.5, lies 14.5 px behind the wall at x 70: it is not set,
     * and the room behind the wall stays unknown.
     */
    @Test
    void cellsThatShrinkALittleTakeNothingBeyondAWallOrBeyondWhatWasSeen() {
        FogGrid grid = FogGrid.empty(0, 0, 14_000, 14_000);
        grid.addPolygon(new double[]{70, 0, 3500, 0, 3500, 3500, 70, 3500}, 1000, 1750, 5_000);
        double[] behind = {0, 1000, 70, 1000, 70, 2000, 0, 2000};
        assertThat(grid.at(70.5, 1762.5)).isTrue();
        assertThat(grid.touches(behind)).isFalse();

        FogGrid moved = grid.movedTo(0, 0, 10_990, 10_990);

        assertThat(moved.cell()).isEqualTo(37);
        assertThat(moved.touches(behind)).isFalse();
        assertThat(moved.at(55.5, 1762.5)).isFalse();
        assertThat(moved.cardinality()).isPositive();
        assertNothingNewIsSet(grid, moved, 3500);
    }

    /** From cells of 18 px to cells of 14: nothing is set that was not, on a board explored in an odd shape. */
    @Test
    void cellsThatShrinkFrom18To14SetNothingNew() {
        FogGrid grid = FogGrid.empty(0, 0, 5000, 5000);
        grid.addPolygon(Visibility.polygon(1500, 1500, 900, List.of(new Segment(1000, 1000, 1700, 1300),
                new Segment(1800, 1200, 1900, 2100))), 1500, 1500, 900);
        assertThat(grid.cell()).isEqualTo(18);

        FogGrid moved = grid.movedTo(0, 0, 4400, 4400);

        assertThat(moved.cell()).isEqualTo(FogGrid.BASE_CELL);
        assertThat(moved.cardinality()).isPositive();
        assertNothingNewIsSet(grid, moved, 4400);
    }

    /**
     * A floor seen only along a strip by its edge, not as far as a coarse cell's center in it, stays unknown when the
     * cells shrink.
     */
    @Test
    void aFloorSeenOnlyByItsEdgeStaysUnknownWhenTheCellsShrink() {
        FogGrid grid = FogGrid.empty(0, 0, 14_000, 14_000);
        grid.addPolygon(new double[]{900, 0, 1400, 0, 1400, 1008, 900, 1008}, 1150, 500, 5_000);
        double[] floor = {1000, 1000, 1280, 1000, 1280, 1280, 1000, 1280};
        assertThat(grid.touches(floor)).isFalse();

        assertThat(grid.movedTo(0, 0, 3500, 3500).touches(floor)).isFalse();
    }

    /**
     * On a grid of 47 px cells the cell the eye stands in is set only when its center is in view, so a set cell's
     * center is always a point seen; on base cells it always is (a token sees the square it stands on).
     */
    @Test
    void theEyesOwnCellIsSetOnlyOnBaseCells_onACoarseGridOnlyWhenItsCenterIsInView() {
        FogGrid far = FogGrid.empty(0, 0, 14_000, 14_000);
        far.addPolygon(new double[]{0, 0, 5, 0, 5, 5, 0, 5}, 2, 2, 100);
        FogGrid near = FogGrid.empty(0, 0, 14_000, 14_000);
        near.addPolygon(new double[]{18, 18, 22, 18, 22, 22, 18, 22}, 20, 20, 100);
        FogGrid inView = FogGrid.empty(0, 0, 14_000, 14_000);
        inView.addPolygon(new double[]{18, 18, 30, 18, 30, 30, 18, 30}, 20, 20, 100);
        FogGrid base = FogGrid.empty(0, 0, 3500, 3500);
        base.addPolygon(new double[]{0, 0, 1, 0, 1, 1, 0, 1}, 0.5, 0.5, 100);

        assertThat(far.cell()).isEqualTo(47);
        assertThat(far.cardinality()).isZero();
        assertThat(near.cardinality()).isZero();
        assertThat(inView.at(20, 20)).isTrue();
        assertThat(base.at(0.5, 0.5)).isTrue();
    }

    /**
     * A PC pressed against a wall on a board of 47 px cells, then the board made smaller (14 px cells): its own cell,
     * whose center lies behind the wall, was never set, so nothing behind the wall becomes known.
     */
    @Test
    void aPcPressedAgainstAWallOnACoarseGridRevealsNothingBehindItWhenTheCellsShrink() {
        FogGrid grid = FogGrid.empty(0, 0, 14_000, 14_000);
        grid.addPolygon(new double[]{597, 87.5, 1097, 87.5, 1097, 1087.5, 597, 1087.5}, 597.3, 587.5, 500);
        double[] room = {300, 300, 597, 300, 597, 900, 300, 900};
        assertThat(grid.at(587.5, 587.5)).isFalse();

        FogGrid moved = grid.movedTo(0, 0, 4400, 4400);

        assertThat(moved.cell()).isEqualTo(FogGrid.BASE_CELL);
        assertThat(moved.at(581, 581)).isFalse();
        assertThat(moved.touches(room)).isFalse();
        assertThat(moved.cardinality()).isPositive();
    }

    /** Every point set in {@code moved} was set in {@code grid}, sampled every 2 px over the old board. */
    private static void assertNothingNewIsSet(FogGrid grid, FogGrid moved, int size) {
        for (int y = 0; y < size; y += 2) {
            for (int x = 0; x < size; x += 2) {
                if (moved.at(x, y)) {
                    assertThat(grid.at(x, y)).as("(%d, %d)", x, y).isTrue();
                }
            }
        }
    }

    @Test
    void hugeMapsGetCoarserCellsInsteadOfHugeBitmaps() {
        FogGrid grid = FogGrid.empty(0, 0, 20_000, 20_000);

        assertThat((long) grid.cols() * grid.rows()).isLessThanOrEqualTo(FogGrid.MAX_CELLS);
        assertThat(grid.cell()).isGreaterThan(FogGrid.BASE_CELL);
    }

    /**
     * The cells a polygon sets are exactly those whose center {@link Polygon#contains} puts inside it and that lie
     * in the circle: checked one cell at a time, as the fill did before it worked a row at a time, on the fields of
     * vision of random rooms, with walls touching cell centers and running along rows.
     */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10})
    void setsTheCellsWhoseCenterIsInsideThePolygonAndTheCircle(long seed) {
        Random random = new Random(seed);
        double ox = 300 + random.nextInt(400);
        double oy = 300 + random.nextInt(400);
        double radius = 100 + random.nextInt(300);
        List<Segment> walls = new ArrayList<>();
        for (int i = 0; i < 40; i++) {
            double x = random.nextInt(1000);
            double y = random.nextInt(1000);
            if (i % 4 == 0) {
                walls.add(new Segment(x, 7 + 14 * random.nextInt(70), x + random.nextInt(200), 7 + 14 * random.nextInt(70)));
            } else if (i % 4 == 1) {
                double row = 7 + 14 * random.nextInt(70); // along a row of cell centers
                walls.add(new Segment(x, row, x + 50 + random.nextInt(200), row));
            } else {
                walls.add(new Segment(x, y, x + random.nextInt(300) - 150, y + random.nextInt(300) - 150));
            }
        }
        double[] polygon = Visibility.polygon(ox, oy, radius, walls);
        FogGrid grid = FogGrid.empty(0, 0, 1000, 1000);

        grid.addPolygon(polygon, ox, oy, radius);

        for (int row = 0; row < grid.rows(); row++) {
            for (int col = 0; col < grid.cols(); col++) {
                double cx = (col + 0.5) * grid.cell();
                double cy = (row + 0.5) * grid.cell();
                boolean expected = Polygon.contains(polygon, cx, cy)
                        && (cx - ox) * (cx - ox) + (cy - oy) * (cy - oy) <= radius * radius
                        || col == (int) Math.floor(ox / grid.cell()) && row == (int) Math.floor(oy / grid.cell());
                assertThat(grid.get(col, row)).as("cell %d, %d", col, row).isEqualTo(expected);
            }
        }
    }

    /**
     * As above for any outline, not only a field of vision: its edges crossing each other, lying along rows of cell
     * centers, ending on them, running far off the board either way and, in one of three, with a corner that is no
     * number or lies at infinity (where a crossing may be no number either, and counts as beyond every cell); on
     * boards that start anywhere, with base cells and with larger ones. Each edge is looked at for the rows it reaches
     * only, which must find every crossing that looking at every edge for every row finds.
     */
    @ParameterizedTest
    @ValueSource(longs = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24})
    void anyOutlineSetsTheCellsWhoseCenterIsInsideItAndTheCircle(long seed) {
        Random random = new Random(seed);
        int originX = random.nextInt(2000) - 1000;
        int originY = random.nextInt(2000) - 1000;
        int size = seed % 4 == 0 ? 9000 : 400 + random.nextInt(900); // 9000: cells larger than the base cell
        FogGrid grid = FogGrid.empty(originX, originY, size, size);
        int cell = grid.cell();
        int corners = 3 + random.nextInt(seed % 2 == 0 ? 8 : 300);
        double[] polygon = new double[corners * 2];
        for (int i = 0; i < corners; i++) {
            double x = originX + random.nextDouble() * size * 1.4 - size * 0.2;
            double y = switch (random.nextInt(6)) {
                case 0 -> originY + (random.nextInt(size / cell) + 0.5) * cell; // on a row of cell centers
                case 1 -> i > 0 ? polygon[2 * i - 1] : originY; // an edge along the board
                case 2 -> originY + (random.nextDouble() * 40 - 20) * size; // far off the board
                default -> originY + random.nextDouble() * size * 1.4 - size * 0.2;
            };
            polygon[2 * i] = x;
            polygon[2 * i + 1] = y;
        }
        if (seed % 3 == 0) {
            polygon[2 * random.nextInt(corners) + 1] = List.of(Double.NaN, Double.POSITIVE_INFINITY,
                    Double.NEGATIVE_INFINITY, 1e300, -1e300).get(random.nextInt(5));
        }
        double ox = originX + random.nextDouble() * size;
        double oy = originY + random.nextDouble() * size;
        double radius = size * (0.2 + random.nextDouble());

        grid.addPolygon(polygon, ox, oy, radius);

        boolean numbers = Arrays.stream(polygon).allMatch(Double::isFinite);
        int set = 0;
        for (int row = 0; row < grid.rows(); row++) {
            double cy = originY + (row + 0.5) * cell;
            double[] crossings = everyEdgesCrossings(polygon, cy);
            for (int col = 0; col < grid.cols(); col++) {
                double cx = originX + (col + 0.5) * cell;
                long beyond = Arrays.stream(crossings).filter(x -> !(x <= cx)).count();
                boolean expected = beyond % 2 == 1
                        && (cx - ox) * (cx - ox) + (cy - oy) * (cy - oy) <= radius * radius
                        || cell == FogGrid.BASE_CELL && col == (int) Math.floor((ox - originX) / cell)
                        && row == (int) Math.floor((oy - originY) / cell);
                assertThat(grid.get(col, row)).as("cell %d, %d", col, row).isEqualTo(expected);
                if (numbers) {
                    // The same as asking for each cell by itself
                    assertThat(beyond % 2 == 1).as("cell %d, %d", col, row)
                            .isEqualTo(Polygon.contains(polygon, cx, cy));
                }
                set += expected ? 1 : 0;
            }
        }
        assertThat(grid.cardinality()).isEqualTo(set);
    }

    /** Where the line at {@code y} crosses the outline's edges, every edge asked: as the fill found them before. */
    private static double[] everyEdgesCrossings(double[] polygon, double y) {
        int corners = polygon.length / 2;
        double[] crossings = new double[corners];
        int count = 0;
        for (int i = 0, j = corners - 1; i < corners; j = i++) {
            if (Polygon.crosses(polygon, i, j, y)) {
                crossings[count++] = Polygon.crossingX(polygon, i, j, y);
            }
        }
        return Arrays.copyOf(crossings, count);
    }

    @Test
    void anOutlineWithoutCornersOrBesideTheBoardSetsNothing() {
        FogGrid grid = FogGrid.empty(0, 0, 700, 700);

        grid.addPolygon(new double[0], 5000, 5000, 100);
        grid.addPolygon(new double[]{-500, -500, -400, -500, -400, -400}, -450, -450, 100);
        grid.addPolygon(new double[]{100, 2000, 200, 2000, 200, 2100}, 150, 2050, 100);

        assertThat(grid.cardinality()).isZero();
        assertThat(grid.touches(new double[0])).isFalse();
        assertThat(grid.touches(new double[]{100, 2000, 200, 2000, 200, 2100})).isFalse();
    }

    @Test
    void aGridIsTheSameAsOneWithTheSameCellsSet_andCoversOneWithNoMoreSet() {
        FogGrid room = FogGrid.empty(0, 0, 700, 700);
        room.addPolygon(new double[]{140, 140, 280, 140, 280, 280, 140, 280}, 210, 210, 300);
        FogGrid both = room.copy();
        both.addPolygon(new double[]{420, 420, 560, 420, 560, 560, 420, 560}, 490, 490, 300);
        FogGrid other = FogGrid.empty(0, 0, 700, 700);
        other.addPolygon(new double[]{420, 420, 560, 420, 560, 560, 420, 560}, 490, 490, 300);

        assertThat(room.sameAs(room.copy())).isTrue();
        assertThat(room.sameAs(both)).isFalse();
        assertThat(room.emptied().sameAs(FogGrid.empty(0, 0, 700, 700))).isTrue();

        assertThat(both.covers(room)).isTrue();
        assertThat(both.covers(other)).isTrue();
        assertThat(both.covers(both.copy())).isTrue();
        assertThat(room.covers(both)).isFalse();
        assertThat(room.covers(other)).isFalse();
        assertThat(room.covers(room.emptied())).isTrue();
    }

    /** Cells of 14 px: the room added spans x 420 to 560 and y 280 to 350, and the box is a cell wider on every side. */
    @Test
    void theBoxAroundWhatIsSetAndWasNotIsACellWiderThanThoseCells_andAroundNothingWhenNoneIs() {
        FogGrid before = FogGrid.empty(0, 0, 700, 700);
        before.addPolygon(new double[]{140, 140, 280, 140, 280, 280, 140, 280}, 210, 210, 300);
        FogGrid after = before.copy();
        after.addPolygon(new double[]{420, 280, 560, 280, 560, 350, 420, 350}, 490, 315, 300);
        assertThat(after.cell()).isEqualTo(14);

        Box more = after.moreThan(before);

        assertThat(more).isEqualTo(new Box(420 - 14, 280 - 14, 560 + 14, 350 + 14));
        for (int x = 7; x < 700; x += 14) {
            for (int y = 7; y < 700; y += 14) {
                if (after.at(x, y) && !before.at(x, y)) {
                    assertThat(more.misses(x, y, x, y)).as("the new cell at %s, %s", x, y).isFalse();
                }
            }
        }
        Box nothing = after.moreThan(after.copy());
        assertThat(nothing.misses(490, 315, 490, 315)).isTrue();
        assertThat(nothing.overlaps(new Box(0, 0, 700, 700))).isFalse();
        assertThat(before.moreThan(after).overlaps(new Box(0, 0, 700, 700))).as("less, not more").isFalse();
    }

    /** A board that starts elsewhere than at 0, 0: the box is in the board's own coordinates. */
    @Test
    void theBoxAroundWhatIsNewIsWhereTheBoardIs() {
        FogGrid before = FogGrid.empty(-280, 140, 700, 700);
        FogGrid after = before.copy();
        after.addPolygon(new double[]{-140, 280, -70, 280, -70, 420, -140, 420}, -105, 350, 300);

        assertThat(after.moreThan(before)).isEqualTo(new Box(-140 - 14, 280 - 14, -70 + 14, 420 + 14));
    }

    @Test
    void whatIsNewIsNotAskedOfGridsOfDifferentBoards() {
        FogGrid grid = FogGrid.empty(0, 0, 700, 700);

        assertThatThrownBy(() -> grid.moreThan(FogGrid.empty(14, 0, 700, 700)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> grid.moreThan(FogGrid.empty(0, 0, 9000, 9000)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    /** The same bits mean other cells on a board that starts elsewhere or has other cells. */
    @Test
    void aGridOfAnotherBoardIsNeitherTheSameNorCovered() {
        FogGrid grid = FogGrid.empty(0, 0, 700, 700);
        grid.addPolygon(new double[]{140, 140, 280, 140, 280, 280, 140, 280}, 210, 210, 300);

        for (FogGrid elsewhere : List.of(FogGrid.fromBytes(14, 0, 700, 700, grid.toBytes()),
                FogGrid.fromBytes(0, -14, 700, 700, grid.toBytes()),
                FogGrid.fromBytes(0, 0, 714, 700, grid.toBytes()),
                FogGrid.fromBytes(0, 0, 700, 714, grid.toBytes()),
                FogGrid.fromBytes(0, 0, 9000, 9000, grid.toBytes()))) {
            assertThat(elsewhere.sameAs(grid)).isFalse();
            assertThat(elsewhere.covers(grid)).isFalse();
            assertThat(grid.covers(elsewhere)).isFalse();
        }
    }
}
