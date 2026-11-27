package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/** The corners of an object, which the fog of war and the exports work from. */
class MapObjectOutlineTests {

    /**
     * A rectangle's corners are those of its frame at half its width and height either way ({@link ObjectFrame}), to
     * the last bit of what they were worked out as on their own: the fog of war must not change by a hair.
     */
    @Test
    void aRectanglesCornersAreThoseOfItsFrame_toTheLastBit() {
        Random random = new Random(7);
        for (int i = 0; i < 10_000; i++) {
            double x = random.nextDouble() * 20_000 - 1_000;
            double y = random.nextDouble() * 20_000 - 1_000;
            double width = 0.1 + random.nextDouble() * 49.9;
            double height = 0.1 + random.nextDouble() * 49.9;
            double rotation = random.nextInt(4) == 0 ? random.nextInt(4) * 90 : random.nextDouble() * 360;

            assertThat(MapObject.outline(x, y, width, height, rotation, false, BoardGrid.SQUARE))
                    .containsExactly(rotated(x, y, width, height, rotation, BoardGrid.SQUARE));
        }
    }

    @Test
    void aRoundObjectHasItsCornersOnItsEdge() {
        double[] outline = MapObject.outline(700, 350, 2, 2, 0, true, BoardGrid.SQUARE);

        assertThat(outline).hasSize(2 * MapObject.ROUND_CORNERS).startsWith(770, 350);
        for (int i = 0; i < MapObject.ROUND_CORNERS; i++) {
            assertThat(Math.hypot(outline[2 * i] - 700, outline[2 * i + 1] - 350)).isCloseTo(70, within(1e-9));
        }
    }

    /** The corners as worked out before they were the frame's: each half size turned about the centre. */
    private static double[] rotated(double x, double y, double width, double height, double rotation,
                                    double squareSize) {
        double halfWidth = width * squareSize / 2;
        double halfHeight = height * squareSize / 2;
        double radians = Math.toRadians(rotation);
        double cos = Math.cos(radians);
        double sin = Math.sin(radians);
        double[][] corners = {{-halfWidth, -halfHeight}, {halfWidth, -halfHeight}, {halfWidth, halfHeight},
                {-halfWidth, halfHeight}};
        double[] outline = new double[8];
        for (int i = 0; i < 4; i++) {
            outline[2 * i] = x + corners[i][0] * cos - corners[i][1] * sin;
            outline[2 * i + 1] = y + corners[i][0] * sin + corners[i][1] * cos;
        }
        return outline;
    }
}
