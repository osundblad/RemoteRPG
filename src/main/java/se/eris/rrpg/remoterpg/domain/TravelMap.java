package se.eris.rrpg.remoterpg.domain;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.Setter;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.Arrays;
import java.util.UUID;

/**
 * What is on a map of the kind {@link MapKind#TRAVEL}: a land of hexes (see {@link TravelGrid} for how they are
 * numbered), each explored by the party or not.
 */
@Getter
@AllArgsConstructor
public class TravelMap {

    /** The altitude of a hex the GM gave none: the usual one of its terrain, also when that changes. */
    public static final short USUAL_ALTITUDE = Short.MIN_VALUE;
    /** How far above and below the sea a hex may be, in meters. */
    public static final int MAX_ALTITUDE = 12_000;
    /** The bits of {@link #lines} for rivers, one for each of {@link TravelGrid#DIRECTIONS}: along that side. */
    public static final int RIVERS = 0b111;
    /** The bits for roads, likewise: from the hex's middle to that neighbor's. */
    public static final int ROADS = 0b111000;

    /**
     * The bits of {@link #sideRoads}: a road along the inside of each of the hex's six sides, numbered round it as the
     * directions of {@link TravelGrid#next}. So a road beside a river is on the bank whose hex has it.
     */
    public static final int SIDE_ROADS = 0b111111;

    /** What the party is called until the GM names it. */
    public static final String THE_PARTY = "The party";

    private final UUID mapId;

    private final int columns;

    private final int rows;

    /** The terrain of each hex, as {@link TravelTerrain#code()}. */
    private final byte[] terrain;

    /** The vegetation of each hex, as {@link TravelVegetation#code()}. */
    private final byte[] vegetation;

    /** The altitude of each hex in meters, two bytes, the high one first; or {@link #USUAL_ALTITUDE}. */
    private final byte[] altitude;

    /** The rivers and roads of each hex (see {@link #RIVERS} and {@link #ROADS}). */
    private final byte[] lines;

    /** A bit for each hex, the lowest of a byte first: whether the players have explored it. */
    private final byte[] explored;

    /** A bit for each hex, likewise: whether the GM has painted it, so that it hides the {@link #picture}. */
    private final byte[] painted;

    /** The roads along the sides of each hex (see {@link #SIDE_ROADS}). */
    private final byte[] sideRoads;

    /** The number of the hex the party is in; null until the GM has placed it. */
    @Setter
    private @Nullable Integer partyHex;

    /** What the party is called on this map. */
    @Setter
    private String partyName;

    /** The party's picture on this map, one of the campaign's; null for the ordinary sign. */
    @Setter
    private @Nullable UUID partyImageId;

    /** What the GM paints the land over; null for nothing. */
    @Setter
    private @Nullable TravelPicture picture;

    /** A land of one terrain with nothing on it, all unexplored and none of it painted. */
    public static @NonNull TravelMap blank(UUID mapId, int columns, int rows, TravelTerrain terrain) {
        int size = columns * rows;
        byte[] land = new byte[size];
        Arrays.fill(land, terrain.code());
        byte[] altitude = new byte[2 * size];
        for (int i = 0; i < size; i++) {
            putAltitude(altitude, i, USUAL_ALTITUDE);
        }
        return new TravelMap(mapId, columns, rows, land, new byte[size], altitude, new byte[size],
                new byte[(size + 7) / 8], new byte[(size + 7) / 8], new byte[size], null, THE_PARTY, null, null);
    }

    public @NonNull TravelGrid grid(GridShape shape) {
        return new TravelGrid(shape, columns, rows);
    }

    public boolean isExplored(int hex) {
        return has(explored, hex);
    }

    public boolean isPainted(int hex) {
        return has(painted, hex);
    }

    private static boolean has(byte[] bits, int hex) {
        return (bits[hex >> 3] >> (hex & 7) & 1) != 0;
    }

    /** Marks a hex as painted or not. */
    public void setPainted(int hex, boolean now) {
        if (isPainted(hex) != now) {
            painted[hex >> 3] ^= (byte) (1 << (hex & 7));
        }
    }

    /** Marks a hex as explored or not. Whether that changed it. */
    public boolean setExplored(int hex, boolean now) {
        if (isExplored(hex) == now) {
            return false;
        }
        explored[hex >> 3] ^= (byte) (1 << (hex & 7));
        return true;
    }

    /** The altitude at a place of an array of them, as {@link #altitude} holds them. */
    public static short altitudeAt(byte[] altitudes, int place) {
        return (short) (altitudes[2 * place] << 8 | altitudes[2 * place + 1] & 0xff);
    }

    /** Puts an altitude at a place of an array of them. */
    public static void putAltitude(byte[] altitudes, int place, short altitude) {
        altitudes[2 * place] = (byte) (altitude >> 8);
        altitudes[2 * place + 1] = (byte) altitude;
    }

    /** Whether the hex is sea or lake. */
    public boolean isWater(int hex) {
        TravelTerrain here = TravelTerrain.of(terrain[hex]);
        return here == TravelTerrain.SEA || here == TravelTerrain.LAKE;
    }

    /** Whether a road leads between two hexes next to each other: from middle to middle, or along their sides. */
    public boolean hasRoad(TravelGrid grid, int a, int b) {
        for (int side = 0; side < TravelGrid.SIDES; side++) {
            if (grid.next(a, side) == b) {
                return hasLine(0b1000, a, b, side) || sideRoadsMeet(a, b, side);
            }
        }
        return false;
    }

    /**
     * Whether there is a river along the side between {@code hex} and {@code next}, or a road between them: {@code first}
     * is its bit for the first of the directions, and {@code side} the one {@code next} lies in.
     */
    private boolean hasLine(int first, int hex, int next, int side) {
        int own = TravelGrid.DIRECTIONS.size();
        return side < own ? (lines[hex] & first << side) != 0 : (lines[next] & first << side - own) != 0;
    }

    /**
     * Whether a road along the sides of {@code a} goes on along those of {@code b}, which lies past {@code side}: they
     * meet at one of the two corners the hexes share. Where a river runs between them, a road that crosses it does, over a
     * bridge, but not one that runs along it, which stays on its bank.
     */
    private boolean sideRoadsMeet(int a, int b, int side) {
        boolean river = hasLine(1, a, b, side);
        boolean alongA = hasSideRoad(a, side);
        boolean alongB = hasSideRoad(b, side + 3);
        // At each corner, the other side of each hex that ends there
        return meet(river, alongA, hasSideRoad(a, side + 1), alongB, hasSideRoad(b, side + 2))
                || meet(river, alongA, hasSideRoad(a, side - 1), alongB, hasSideRoad(b, side + 4));
    }

    private static boolean meet(boolean river, boolean alongA, boolean otherA, boolean alongB, boolean otherB) {
        return river ? !alongA && !alongB && otherA && otherB : (alongA || otherA) && (alongB || otherB);
    }

    /** Whether a road runs along a side of the hex, counted on round it from any number. */
    public boolean hasSideRoad(int hex, int side) {
        return (sideRoads[hex] >> Math.floorMod(side, TravelGrid.SIDES) & 1) != 0;
    }

    /**
     * The rivers and roads of the hex that the players see: all of an explored one, and of another those it shares with
     * an explored neighbor.
     */
    public byte linesSeen(TravelGrid grid, int hex) {
        if (isExplored(hex) || lines[hex] == 0) {
            return lines[hex];
        }
        int seen = 0;
        for (int direction = 0; direction < TravelGrid.DIRECTIONS.size(); direction++) {
            int next = grid.next(hex, direction);
            if (next >= 0 && isExplored(next)) {
                seen |= 0b1001 << direction;
            }
        }
        return (byte) (lines[hex] & seen);
    }
}
