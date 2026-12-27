package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.jspecify.annotations.NonNull;

import java.util.EnumMap;
import java.util.Map;

/**
 * How long the hexes of a travel map take to travel; what is missing in the JSON gets its default, so every one is
 * there. The frontend's {@code travel-time.ts} works the same times out, for the route it shows before the party
 * leaves; {@code travel-time.cases.json} holds both to the same.
 *
 * @param hexMinutes   how long a plain hex takes on foot, in minutes (default 2 hours)
 * @param waterMinutes how long a hex takes by boat, in minutes (default 1 hour)
 * @param hexKm        how far it is across a hex, in kilometers, shown beside the time (default 10)
 * @param terrain      how long the terrains that slow the party take, in percent of a plain hex
 * @param vegetation   the same for what grows there; a hex takes the one times the other
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record TravelTimes(Integer hexMinutes, Integer waterMinutes, Integer hexKm,
                          Map<TravelTerrain, Integer> terrain, Map<TravelVegetation, Integer> vegetation) {

    /** The longest a hex may take, a week, and the longest one may be, in kilometers. */
    public static final int MAX_MINUTES = 7 * 24 * 60;
    public static final int MAX_KM = 1000;
    /** The least and most a terrain or vegetation may take, in percent of a plain hex. */
    public static final int MIN_PERCENT = 10;
    public static final int MAX_PERCENT = 1000;

    private static final Map<TravelTerrain, Integer> TERRAIN = Map.of(TravelTerrain.HILLS, 150,
            TravelTerrain.MOUNTAINS, 300, TravelTerrain.PEAKS, 400);
    private static final Map<TravelVegetation, Integer> VEGETATION = Map.of(TravelVegetation.FARMLAND, 100,
            TravelVegetation.FOREST, 150, TravelVegetation.CONIFERS, 150, TravelVegetation.JUNGLE, 200,
            TravelVegetation.MARSH, 200, TravelVegetation.DESERT, 150, TravelVegetation.TUNDRA, 100,
            TravelVegetation.ICE, 200);

    public static final TravelTimes DEFAULT = new TravelTimes(null, null, null, null, null);

    public TravelTimes {
        hexMinutes = hexMinutes == null ? 120 : hexMinutes;
        waterMinutes = waterMinutes == null ? 60 : waterMinutes;
        hexKm = hexKm == null ? 10 : hexKm;
        terrain = filled(TravelTerrain.class, TERRAIN, terrain);
        vegetation = filled(TravelVegetation.class, VEGETATION, vegetation);
    }

    /** The defaults with what is given for any of them; anything else given is left out. */
    private static <K extends Enum<K>> Map<K, Integer> filled(Class<K> kind, Map<K, Integer> defaults,
                                                              Map<K, Integer> given) {
        Map<K, Integer> all = new EnumMap<>(kind);
        all.putAll(defaults);
        if (given != null) {
            all.replaceAll((key, percent) -> given.get(key) == null ? percent : given.get(key));
        }
        return Map.copyOf(all);
    }

    /**
     * How long it takes from a hex to the one next to it, in minutes, or -1 when that cannot be done that way: on foot
     * nobody walks into water, and a boat goes from water or to it. A road makes a hex as a plain one.
     */
    public int minutes(@NonNull TravelMap land, @NonNull TravelGrid grid, @NonNull TravelWay way, int from, int to) {
        if (way == TravelWay.BOAT) {
            return land.isWater(from) || land.isWater(to) ? waterMinutes : -1;
        }
        if (land.isWater(to)) {
            return -1;
        }
        if (land.hasRoad(grid, from, to)) {
            return hexMinutes;
        }
        long percents = (long) terrain.getOrDefault(TravelTerrain.of(land.getTerrain()[to]), 100)
                * vegetation.getOrDefault(TravelVegetation.values()[land.getVegetation()[to]], 100);
        return (int) ((hexMinutes * percents + 5000) / 10_000);
    }
}
