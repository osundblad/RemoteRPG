package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.MapFloor;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class FloorValuesTests {

    private static final List<Double> SQUARE = List.of(0.0, 0.0, 70.0, 0.0, 70.0, 70.0, 0.0, 70.0);

    private final MapFloor floor = new MapFloor(UUID.randomUUID(), UUID.randomUUID(), 1);

    private void set(String name, List<Double> points, double tile, double rotation, double offset, double soft,
                     double opacity) {
        FloorValues.set(floor, name, points, tile, rotation, offset, offset, soft, opacity);
    }

    @Test
    void valuesAreTrimmedAndRounded() {
        set("  Planks ", List.of(0.001, 0.0, 70.126, 0.0, 70.0, 70.0), 16.004, -90, 3.14159, 0.333, 0.555);

        assertThat(floor.getName()).isEqualTo("Planks");
        assertThat(floor.getPoints()).isEqualTo("0.0,0.0,70.13,0.0,70.0,70.0");
        assertThat(floor.getTileSquares()).isEqualTo(16);
        assertThat(floor.getRotation()).isEqualTo(270);
        assertThat(floor.getOffsetX()).isEqualTo(3.14);
        assertThat(floor.getSoftEdge()).isEqualTo(0.33);
        assertThat(FloorValues.corners(floor.getPoints())).isEqualTo(3);
    }

    @ParameterizedTest
    @CsvSource({"'',16,0,0,0,1,name", "Planks,0.2,0,0,0,1,repeat", "Planks,41,0,0,0,1,repeat", "Planks,NaN,0,0,0,1,repeat",
            "Planks,16,Infinity,0,0,1,Rotation", "Planks,16,0,200000,0,1,Coordinate", "Planks,16,0,0,-1,1,soft edge",
            "Planks,16,0,0,11,1,soft edge", "Planks,16,0,0,0,0,Opacity", "Planks,16,0,0,0,1.1,Opacity"})
    void valuesOutsideTheLimitsAreRefused(String name, double tile, double rotation, double offset, double soft,
                                          double opacity, String told) {
        assertThatThrownBy(() -> set(name, SQUARE, tile, rotation, offset, soft, opacity))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining(told);
        assertThat(floor.getName()).as("nothing is set").isNull();
    }

    @Test
    void aNameOfMoreThan50CharactersIsRefused() {
        assertThatThrownBy(() -> set("x".repeat(51), SQUARE, 16, 0, 0, 0, 1)).hasMessageContaining("name");
    }

    private void refused(List<Double> points, String told) {
        assertThatThrownBy(() -> set("Planks", points, 16, 0, 0, 0, 1))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining(told);
    }

    @Test
    void aFloorHasThreeTo200Corners() {
        refused(null, "corners");
        refused(List.of(0.0, 0.0, 70.0, 0.0), "corners");
        refused(List.of(0.0, 0.0, 70.0, 0.0, 70.0), "corners");
        refused(Arrays.asList(0.0, 0.0, 70.0, 0.0, null, 70.0), "corners");
        refused(List.of(0.0, 0.0, 200_000.0, 0.0, 70.0, 70.0), "Coordinate");
        List<Double> circle = circle(200);
        set("Circle", circle, 16, 0, 0, 0, 1);
        refused(circle(201), "corners");
    }

    private static List<Double> circle(int corners) {
        return IntStream.range(0, corners).mapToObj(i -> 2 * Math.PI * i / corners)
                .flatMap(a -> Stream.of(Math.cos(a) * 700, Math.sin(a) * 700)).toList();
    }

    @Test
    void sidesMayTouchButNotCross() {
        refused(List.of(0.0, 0.0, 70.0, 70.0, 70.0, 0.0, 0.0, 60.0), "cross");
        refused(List.of(0.0, 0.0, 700.0, 0.0, 700.0, 700.0, 350.0, -100.0, 0.0, 700.0), "cross");
        // A corner on another side, as of two squares that meet in a point.
        set("Touching", List.of(0.0, 0.0, 70.0, 0.0, 70.0, 70.0, 140.0, 70.0, 140.0, 140.0, 70.0, 140.0, 70.0, 70.0,
                0.0, 70.0), 16, 0, 0, 0, 1);
    }

    @Test
    void aFloorOfNoAreaIsRefused() {
        refused(List.of(0.0, 0.0, 70.0, 0.0, 140.0, 0.0), "too small");
        refused(Collections.nCopies(6, 5.0), "too small");
    }
}
