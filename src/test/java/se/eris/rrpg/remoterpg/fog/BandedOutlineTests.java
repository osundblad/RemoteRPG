package se.eris.rrpg.remoterpg.fog;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.time.Duration;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

class BandedOutlineTests {

    /** Corners on whole numbers, and points at the corners' very heights: where a side counts or not is a matter of bits. */
    @ParameterizedTest
    @ValueSource(ints = {1, 2, 3, 4, 7, 40, 300, 3000})
    void tellsTheSameAsThePolygon(int corners) {
        Random random = new Random(corners);
        for (int round = 0; round < 20; round++) {
            boolean whole = round % 2 == 0;
            double[] polygon = new double[2 * corners];
            for (int i = 0; i < polygon.length; i++) {
                polygon[i] = whole ? random.nextInt(60) - 30 : random.nextDouble() * 60 - 30;
            }
            BandedOutline outline = new BandedOutline(polygon);
            for (int i = 0; i < 500; i++) {
                double x = random.nextInt(4) == 0 ? polygon[2 * random.nextInt(corners)] : random.nextDouble() * 70 - 35;
                double y = random.nextInt(2) == 0 ? polygon[2 * random.nextInt(corners) + 1]
                        : random.nextDouble() * 70 - 35;
                assertThat(outline.contains(x, y)).as("(%s, %s) in round %d", x, y, round)
                        .isEqualTo(Polygon.contains(polygon, x, y));
            }
        }
    }

    @Test
    void nothingIsInAPolygonWithoutCornersOrHeight() {
        assertThat(new BandedOutline(new double[0]).contains(0, 0)).isFalse();
        BandedOutline flat = new BandedOutline(new double[]{0, 5, 10, 5, 20, 5});
        assertThat(flat.contains(5, 5)).isFalse();
        assertThat(flat.contains(5, Double.NaN)).isFalse();
    }

    /** What a lamp among many small walls shines on: every side of it goes from near the lamp to far away, or back. */
    @Test
    void aStarIsNotKeptInEveryBandItsSidesPass() {
        int corners = 8000;
        double[] star = new double[2 * corners];
        for (int i = 0; i < corners; i++) {
            double out = i % 2 == 0 ? 50 : 2000;
            star[2 * i] = out * Math.cos(2 * Math.PI * i / corners);
            star[2 * i + 1] = out * Math.sin(2 * Math.PI * i / corners);
        }
        BandedOutline outline = new BandedOutline(star);
        assertThat(outline.held()).as("before a point is asked about").isZero();
        Random random = new Random(3);

        for (int i = 0; i < 2000; i++) {
            double x = random.nextDouble() * 4000 - 2000;
            double y = random.nextDouble() * 4000 - 2000;
            assertThat(outline.contains(x, y)).as("(%s, %s)", x, y).isEqualTo(Polygon.contains(star, x, y));
        }

        assertThat(outline.held()).as("sides held").isBetween(corners, 5 * corners);
    }

    /** Trying every side for every point takes some 10 billion tries here, and the bands a hundredth of that. */
    @Test
    void aPointIsTriedOnlyAgainstTheSidesNearItsHeight() {
        int corners = 50_000;
        double[] circle = new double[2 * corners];
        for (int i = 0; i < corners; i++) {
            circle[2 * i] = 1000 * Math.cos(2 * Math.PI * i / corners);
            circle[2 * i + 1] = 1000 * Math.sin(2 * Math.PI * i / corners);
        }
        BandedOutline outline = new BandedOutline(circle);
        Random random = new Random(1);

        int inside = assertTimeoutPreemptively(Duration.ofSeconds(4), () -> {
            int count = 0;
            for (int i = 0; i < 200_000; i++) {
                count += outline.contains(random.nextDouble() * 2000 - 1000, random.nextDouble() * 2000 - 1000) ? 1 : 0;
            }
            return count;
        });

        assertThat(inside / 200_000.0).isBetween(0.77, 0.80); // a circle's part of its square
    }
}
