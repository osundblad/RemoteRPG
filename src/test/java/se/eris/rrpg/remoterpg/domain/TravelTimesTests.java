package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonProperty;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.databind.json.JsonMapper;

import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class TravelTimesTests {

    /** How long the hexes take, which the frontend's {@code travel-time.spec.ts} reads too, so both say the same. */
    private static final Path CASES = Path.of("frontend", "src", "app", "travel", "travel-time.cases.json");
    private static final JsonMapper JSON = JsonMapper.builder().build();

    /**
     * A case of the file: a row of hexes, perhaps a road or a river between two of them, roads along the sides of each,
     * and a step from one to the next.
     */
    record Case(@JsonProperty("case") String name, List<Byte> terrain, List<Byte> vegetation, List<Integer> road,
                List<Integer> river, List<Integer> sideRoads, TravelTimes times, TravelWay way, int from, int to, Integer minutes) {

        @Override
        public String toString() {
            return name;
        }
    }

    static List<Case> cases() {
        return List.of(JSON.readValue(CASES.toFile(), Case[].class));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("cases")
    void aHexTakesItsTime(Case c) {
        TravelGrid grid = new TravelGrid(GridShape.HEX_POINTY, c.terrain().size(), 1);
        TravelMap land = TravelMap.blank(UUID.randomUUID(), grid.columns(), 1, TravelTerrain.PLAIN);
        for (int hex = 0; hex < grid.size(); hex++) {
            land.getTerrain()[hex] = c.terrain().get(hex);
            land.getVegetation()[hex] = c.vegetation() == null ? 0 : c.vegetation().get(hex);
        }
        draw(land, grid, c.road(), 0b1000);
        draw(land, grid, c.river(), 1);
        for (int hex = 0; c.sideRoads() != null && hex < grid.size(); hex++) {
            TravelMap.putSideRoads(land.getSideRoads(), hex, c.sideRoads().get(hex));
        }
        TravelTimes times = c.times() == null ? TravelTimes.DEFAULT : c.times();

        assertThat(times.minutes(land, grid, c.way(), c.from(), c.to())).isEqualTo(c.minutes() == null ? -1 : c.minutes());
    }

    /** Draws a line between two hexes, if there is to be one: {@code first} is its bit for the first direction. */
    private static void draw(TravelMap land, TravelGrid grid, List<Integer> between, int first) {
        if (between == null) {
            return;
        }
        int a = between.getFirst();
        for (int direction = 0; direction < TravelGrid.DIRECTIONS.size(); direction++) {
            if (grid.next(a, direction) == between.getLast()) {
                land.getLines()[a] |= (byte) (first << direction);
            }
        }
        assertThat(land.getLines()[a]).as("the line is there").isNotZero();
    }

    @Test
    void whatIsMissing_orIsNoneOfThem_getsTheDefault() {
        TravelTimes times = JSON.readValue("""
                {"hexKm": 5, "terrain": {"HILLS": 200, "SEA": 300}, "vegetation": {"JUNGLE": null}}""",
                TravelTimes.class);

        assertThat(times.hexKm()).isEqualTo(5);
        assertThat(times.hexMinutes()).isEqualTo(120);
        assertThat(times.terrain()).isEqualTo(Map.of(TravelTerrain.HILLS, 200, TravelTerrain.MOUNTAINS, 300,
                TravelTerrain.PEAKS, 400));
        assertThat(times.vegetation()).isEqualTo(TravelTimes.DEFAULT.vegetation());
    }
}
