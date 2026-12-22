package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.service.VttObstacles.Shape;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class VttObstaclesTests {

    private static double[][] line(double... coordinates) {
        double[][] line = new double[coordinates.length / 2][];
        for (int i = 0; i < line.length; i++) {
            line[i] = new double[]{coordinates[2 * i], coordinates[2 * i + 1]};
        }
        return line;
    }

    /** A ring of {@code corners} round (200, 100), closed, the radius of every other one {@code uneven} larger. */
    private static double[][] ring(int corners, double radius, double uneven, int sign) {
        double[][] ring = new double[corners + 1][];
        for (int i = 0; i <= corners; i++) {
            double angle = sign * 2 * Math.PI * (i % corners) / corners + 0.3;
            double r = radius + (i % corners % 2 == 0 ? 0 : uneven);
            ring[i] = new double[]{200 + r * Math.cos(angle), 100 + r * Math.sin(angle)};
        }
        return ring;
    }

    /** A rectangle 140 by 70 round (200, 100), turned. */
    private static double[][] rectangle(double degrees, int first, boolean otherWay) {
        double[] outline = MapObject.outline(200, 100, 2, 1, degrees, false, 70);
        double[][] ring = new double[5][];
        for (int i = 0; i < 5; i++) {
            int corner = Math.floorMod(first + (otherWay ? -i : i), 4);
            ring[i] = new double[]{outline[2 * corner], outline[2 * corner + 1]};
        }
        return ring;
    }

    @ParameterizedTest
    @CsvSource({"0,0,false", "0,1,false", "0,2,true", "0,3,true", "30,0,false", "30,1,true", "340,2,false",
            "44.9,3,true", "90,0,false", "89.98,1,false", "120,0,true"})
    void fourSquareCornersAreARectangle_turnedAsLittleAsItCanBe(double degrees, int first, boolean otherWay) {
        Shape shape = VttObstacles.shape(rectangle(degrees, first, otherWay));

        assertThat(shape.round()).isFalse();
        assertThat(shape.rotation()).isGreaterThanOrEqualTo(0).isLessThan(360);
        assertThat(Math.min(shape.rotation(), 360 - shape.rotation())).isLessThanOrEqualTo(45);
        double[] same = MapObject.outline(shape.x(), shape.y(), shape.width(), shape.height(), shape.rotation(), false, 70);
        for (double[] corner : rectangle(degrees, 0, false)) {
            double nearest = Double.MAX_VALUE;
            for (int i = 0; i < 4; i++) {
                nearest = Math.min(nearest, Math.hypot(same[2 * i] - corner[0], same[2 * i + 1] - corner[1]));
            }
            assertThat(nearest).isLessThan(0.1);
        }
    }

    @Test
    void pointsOnTheSidesOfARectangleAreNoCorners_notEvenTheFirst() {
        assertThat(VttObstacles.shape(line(70, 0, 140, 0, 140, 35, 140, 70, 0, 70, 0, 0, 70, 0)))
                .isEqualTo(new Shape(70, 35, 2, 1, 0, false));
    }

    @ParameterizedTest
    @CsvSource({"8,1", "8,-1", "9,1", "24,-1", "100,1"})
    void evenCornersAllRoundAreADisc(int corners, int sign) {
        Shape shape = VttObstacles.shape(ring(corners, 28, 0.4, sign));

        assertThat(shape.round()).isTrue();
        assertThat(shape.x()).isCloseTo(200, within(0.5));
        assertThat(shape.y()).isCloseTo(100, within(0.5));
        assertThat(shape.width()).isEqualTo(shape.height()).isCloseTo(56.4 / 70, within(0.01));
    }

    @Test
    void anythingElseIsNoShapeOfAnObjects() {
        assertThat(VttObstacles.shape(ring(6, 28, 0, 1))).isNull();
        assertThat(VttObstacles.shape(ring(10, 28, 8, 1))).describedAs("a star").isNull();
        assertThat(VttObstacles.shape(line(0, 0, 140, 0, 160, 70, 20, 70, 0, 0))).describedAs("askew").isNull();
        assertThat(VttObstacles.shape(line(0, 0, 140, 0, 0, 70, 0, 0))).describedAs("a triangle").isNull();
        assertThat(VttObstacles.shape(line(0, 0, 140, 0, 140, 70, 70, 70, 70, 140, 0, 140, 0, 0)))
                .describedAs("an L").isNull();
        assertThat(VttObstacles.shape(line(0, 0, 140, 0, 140, 70, 0, 70))).describedAs("open").isNull();
        assertThat(VttObstacles.shape(line(0, 0, 0, 0, 0, 0, 0, 0, 0, 0))).describedAs("a point").isNull();
        assertThat(VttObstacles.shape(line(0, 0, 70, 0))).isNull();
        assertThat(VttObstacles.shape(line())).isNull();
        double[][] twice = new double[17][];
        for (int i = 0; i < 17; i++) {
            twice[i] = ring(8, 28, 0, 1)[i % 8];
        }
        assertThat(VttObstacles.shape(twice)).describedAs("round twice").isNull();
    }

    @Test
    void oneTooThinOrTooLargeForAnObjectIsNone() {
        assertThat(VttObstacles.shape(line(0, 0, 140, 0, 140, 5, 0, 5, 0, 0))).isNull();
        assertThat(VttObstacles.shape(line(0, 0, 3570, 0, 3570, 70, 0, 70, 0, 0))).isNull();
        assertThat(VttObstacles.shape(line(0, 0, 3500, 0, 3500, 7, 0, 7, 0, 0))).isNotNull();
    }

    private static MapObject object(String color, boolean blocks) {
        MapObject object = new MapObject(UUID.randomUUID(), UUID.randomUUID(), "Rock", null, 0, 0, 1, 1, 1);
        object.setColor(color);
        object.setBlocksVision(blocks);
        return object;
    }

    @Test
    void isOnlyAnObstacle_whenItShowsNothingAndBlocksTheViewOrHasWalls() {
        assertThat(VttObstacles.isOnlyObstacle(object("#ffffff00", true), false)).isTrue();
        assertThat(VttObstacles.isOnlyObstacle(object("#ffffff00", false), true)).isTrue();
        assertThat(VttObstacles.isOnlyObstacle(object("#ffffff00", false), false)).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"#ffffff", "#ffffff80"})
    void isMore_whenItHasAColor(String color) {
        assertThat(VttObstacles.isOnlyObstacle(object(color, true), true)).isFalse();
    }

    @Test
    void isMore_withAPictureOrALight_orAsDarkness() {
        MapObject picture = object("#ffffff00", true);
        picture.setImageId(UUID.randomUUID());
        MapObject roof = object("#ffffff00", true);
        roof.setOverheadImageId(UUID.randomUUID());
        MapObject lamp = object("#ffffff00", true);
        lamp.setLight(new Light(4, "#ffffff", 1, true, true));
        MapObject darkness = object("#ffffff00", true);
        darkness.setVisionLimit(0);

        assertThat(new MapObject[]{picture, roof, lamp, darkness})
                .noneMatch(object -> VttObstacles.isOnlyObstacle(object, true));
    }

    @Test
    void anObstacleWithAShapeOfAnObjectsNeedsNoWalls_anotherOneForEachSegment() {
        List<Segment> outline = List.of(new Segment(0, 0, 70, 0), new Segment(70, 0, 0, 70),
                new Segment(0, 70, 0, 0));

        assertThat(new VttObstacles.Obstacle(new Shape(35, 35, 1, 1, 0, false), outline).walls()).isZero();
        assertThat(new VttObstacles.Obstacle(null, outline).walls()).isEqualTo(3);
    }
}
