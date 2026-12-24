package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class ReachTests {

    private static final double[] SQUARE = {0, 0, 400, 0, 400, 400, 0, 400};

    @Test
    void theViewEndsALittleBeyondTheLastKnownOne_orAtItsEdge() {
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(new double[]{0, 0, 300, 0, 300, 400, 0, 400}, 200, 200, 1_000);

        double[] cut = Reach.cut(SQUARE, List.of(), 200, 200, 1_000, known);

        double right = 0;
        double left = 400;
        for (int i = 0; i + 1 < cut.length; i += 2) {
            right = Math.max(right, cut[i]);
            left = Math.min(left, cut[i]);
        }
        assertThat(right).isBetween(300.0, 300.0 + (Reach.BEYOND + 1) * known.cell());
        assertThat(left).isCloseTo(0, within(1e-9));
    }

    /**
     * On a board of 47 px cells the view goes on {@value Reach#BEYOND} base cells (35 px) beyond the last known cell,
     * as on a board of base cells, not {@value Reach#BEYOND} of its own cells.
     */
    @Test
    void howFarBeyondIsMeasuredInWorldPixels_onACoarseGridToo() {
        FogGrid known = FogGrid.empty(0, 0, 14_000, 14_000);
        known.addPolygon(new double[]{0, 0, 300, 0, 300, 400, 0, 400}, 200, 200, 1_000);
        assertThat(known.cell()).isEqualTo(47);
        assertThat(known.at(290, 200)).isFalse(); // the cell from 282 to 329 has its center beyond 300

        double[] cut = Reach.cut(SQUARE, List.of(), 200, 200, 1_000, known);

        double right = 0;
        for (int i = 0; i + 1 < cut.length; i += 2) {
            right = Math.max(right, cut[i]);
        }
        assertThat(right).isBetween(282.0, 282 + Reach.BEYOND * FogGrid.BASE_CELL);
    }

    @Test
    void theRadiusCutsItToo() {
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(SQUARE, 200, 200, 1_000);

        double[] cut = Reach.cut(SQUARE, List.of(), 200, 200, 100, known);

        for (int i = 0; i + 1 < cut.length; i += 2) {
            assertThat(Math.hypot(cut[i] - 200, cut[i + 1] - 200)).isBetween(99.0, 100.1);
        }
    }

    @Test
    void whereTheKnownCellsStopShortOfTheView_whatIsCutIsMadeOfThemAlone() {
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(new double[]{150, 150, 250, 150, 250, 250, 150, 250}, 200, 200, 1_000);
        // The same view with a corner more, 130 to the right of the origin: far beyond what is known
        double[] notched = {0, 0, 400, 0, 400, 180, 330, 200, 400, 220, 400, 400, 0, 400};

        double[] cut = Reach.cut(SQUARE, List.of(), 200, 200, 1_000, known);

        assertThat(cut).isNotEmpty().isEqualTo(Reach.cut(notched, List.of(), 200, 200, 1_000, known));
        // And with a view that ends elsewhere altogether: the same spots are looked at, in the same directions
        assertThat(Reach.cut(new double[]{-50, 30, 460, -20, 430, 470, 10, 420}, List.of(), 200, 200, 1_000, known))
                .isEqualTo(cut);
        for (int i = 0; i + 1 < cut.length; i += 2) {
            assertThat(Math.hypot(cut[i] - 200, cut[i + 1] - 200)).isBetween(50.0, 50 * Math.sqrt(2) + 36);
        }
    }

    @Test
    void aCornerOfTheViewInKnownGroundIsKeptAsItIs_andOneBeyondItIsNotTold() {
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(new double[]{0, 0, 300, 0, 300, 400, 0, 400}, 200, 200, 1_000);
        // A corner at (290, 210) in known ground, and one at (390, 190) far beyond it
        double[] view = {0, 0, 400, 0, 390, 190, 400, 200, 290, 210, 400, 220, 400, 400, 0, 400};

        double[] cut = Reach.cut(view, List.of(), 200, 200, 1_000, known);

        boolean kept = false;
        for (int i = 0; i + 1 < cut.length; i += 2) {
            kept |= cut[i] == 290 && cut[i + 1] == 210;
            double direction = Math.atan2(cut[i + 1] - 200, cut[i] - 200);
            assertThat(Math.abs(direction - Math.atan2(190 - 200, 390 - 200))).as("towards the corner beyond")
                    .isGreaterThan(1e-6);
        }
        assertThat(kept).as("the corner in known ground").isTrue();
    }

    @Test
    void whereAllIsKnown_theViewPastAnEndOfAWallKeepsItsShape() {
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(SQUARE, 200, 200, 1_000);
        double[] view = Visibility.sight(200, 200, 150, List.of(new Segment(260, 150, 260, 230))).polygon();

        double[] cut = Reach.cut(view, List.of(), 200, 200, 150, known);

        Random random = new Random(5);
        for (int i = 0; i < 4000; i++) {
            double x = 200 + (random.nextDouble() - 0.5) * 290;
            double y = 200 + (random.nextDouble() - 0.5) * 290;
            boolean nearTheEdge = false;
            for (int corner = 0; corner < view.length / 2; corner++) {
                nearTheEdge |= Polygon.edge(view, corner).distanceTo(x, y) < 0.5;
            }
            if (!nearTheEdge && Math.hypot(x - 200, y - 200) < 149) {
                assertThat(Polygon.contains(cut, x, y)).as("%s, %s", x, y).isEqualTo(Polygon.contains(view, x, y));
            }
        }
    }

    @Test
    void aCornerOnAStraightStretchOfTheView_andASecondOneInTheSamePlace_changeNothing() {
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(SQUARE, 200, 200, 1_000);

        double[] cut = Reach.cut(SQUARE, List.of(), 200, 200, 1_000, known);

        assertThat(Reach.cut(new double[]{0, 0, 250, 0, 400, 0, 400, 400, 0, 400}, List.of(), 200, 200, 1_000, known))
                .as("a corner on the top side").isEqualTo(cut);
        // One of the two is kept, whichever: the same points but that one
        double[] twice = Reach.cut(new double[]{0, 0, 400, 0, 400.00005, 0.00002, 400, 400, 0, 400}, List.of(), 200,
                200, 1_000, known);
        assertThat(twice).as("two corners top right").hasSameSizeAs(cut);
        for (int i = 0; i < cut.length; i++) {
            assertThat(twice[i]).as("two corners top right, number %d", i).isCloseTo(cut[i], within(1e-4));
        }
        assertThat(Reach.cut(new double[]{0, 0, 250, 30, 400, 0, 400, 400, 0, 400}, List.of(), 200, 200, 1_000, known))
                .as("a corner the view turns at").isNotEqualTo(cut);
    }

    @Test
    void whereTheViewEndsOnAWall_itIsCutAtTheWallAsItIsDrawn_whereverTheCornersBesideItWereWorkedOutToLie() {
        // Known across the middle only: the corners of the view, at the ends of the wall on its right, are not
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(new double[]{0, 100, 400, 100, 400, 300, 0, 300}, 200, 200, 1_000);
        List<Reach.Face> wall = List.of(new Reach.Face(new Segment(300, 0, 300, 400), 0, 1));
        double[] view = {0, 0, 300, 0, 300, 400, 0, 400};
        // The same view with those corners a little off, as corners worked out from something else are
        double[] off = {0, 0, 300.0003, 0, 299.9996, 400, 0, 400};

        double[] cut = Reach.cut(view, wall, 200, 200, 1_000, known);

        assertThat(Reach.cut(off, wall, 200, 200, 1_000, known)).isEqualTo(cut);
        assertThat(Reach.cut(off, List.of(), 200, 200, 1_000, known)).as("by the corners alone")
                .isNotEqualTo(Reach.cut(view, List.of(), 200, 200, 1_000, known));
        int onTheWall = 0;
        for (int i = 0; i + 1 < cut.length; i += 2) {
            assertThat(cut[i]).isLessThanOrEqualTo(300);
            onTheWall += cut[i] == 300 ? 1 : 0;
        }
        assertThat(onTheWall).isGreaterThan(100);
    }

    @Test
    void aCornerOfTheViewWhereAFixedDirectionEnds_isOnePoint() {
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(SQUARE, 200, 200, 1_000);
        // The view turns straight right of the origin, which is one of the directions looked in
        double[] view = {0, 0, 400, 0, 300, 200, 400, 400, 0, 400};

        double[] cut = Reach.cut(view, List.of(), 200, 200, 1_000, known);

        int there = 0;
        for (int i = 0; i + 1 < cut.length; i += 2) {
            there += Math.abs(cut[i] - 300) < 0.01 && Math.abs(cut[i + 1] - 200) < 0.01 ? 1 : 0;
        }
        assertThat(there).isEqualTo(1);
    }

    @Test
    void pastAnEndOfAWallInKnownGround_theViewIsToldAlongTheLineOfSightOfThatEnd_notOfTheCornerBesideItInTheDark() {
        FogGrid known = FogGrid.empty(0, 0, 400, 400);
        known.addPolygon(new double[]{0, 0, 300, 0, 300, 400, 0, 400}, 200, 200, 1_000);
        // A wall down to (260, 210), and the view past its end to a corner a hair further round, far in the dark
        double[] view = {0, 0, 260, 0, 260, 210, 391.99968, 232.00192, 400, 400, 0, 400};
        double[] halfAHair = {0, 0, 260, 0, 260, 210, 391.99984, 232.00096, 400, 400, 0, 400};

        double[] cut = Reach.cut(view, List.of(), 200, 200, 1_000, known);

        assertThat(Reach.cut(halfAHair, List.of(), 200, 200, 1_000, known)).isEqualTo(cut);
        boolean past = false;
        for (int i = 0; i + 1 < cut.length; i += 2) {
            // On the line from the origin through the end of the wall, beyond it
            past |= cut[i] > 300 && Math.abs((cut[i] - 200) * 10 - (cut[i + 1] - 200) * 60) < 0.01;
        }
        assertThat(past).as("a point past the end, on its line of sight").isTrue();
    }

    @Test
    void nothingIsLeftWhenNothingIsKnown() {
        assertThat(Reach.cut(SQUARE, List.of(), 200, 200, 1_000, FogGrid.empty(0, 0, 400, 400))).isEmpty();
    }
}
