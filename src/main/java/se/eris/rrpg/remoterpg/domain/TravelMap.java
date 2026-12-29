package se.eris.rrpg.remoterpg.domain;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.Setter;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

/**
 * What is on a map of the kind {@link MapKind#TRAVEL}: a land of hexes (see {@link TravelGrid} for how they are
 * numbered), each explored by the players' parties or not.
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
     * How many bytes of {@link #sideRoads} a hex has, each with a bit for every one of its six sides or corners. Sides are
     * numbered round it as the directions of {@link TravelGrid#next}, and side {@code s} runs from corner {@code s + 1} to
     * corner {@code s + 2}. The first byte is for the half of each side from its first corner to where a road through the
     * hexes crosses it, the second for the half from there on (a road along all of the side has both), and the third for
     * the way from each corner in to the middle. So a road beside a river is on the bank whose hex has it.
     */
    public static final int SIDE_ROAD_BYTES = 3;

    /** The bits there are in each of those bytes. */
    private static final int SIX = 0b111111;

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

    /** The roads inside each hex, along its sides and in to its middle (see {@link #SIDE_ROAD_BYTES}). */
    private final byte[] sideRoads;

    /** The parties, the first one first; there always is that one. */
    private final List<TravelParty> parties;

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
                new byte[(size + 7) / 8], new byte[(size + 7) / 8], new byte[SIDE_ROAD_BYTES * size],
                new ArrayList<>(List.of(TravelParty.first(mapId))), null);
    }

    /** The parties, the first one first. */
    public @NonNull List<TravelParty> getParties() {
        return List.copyOf(parties);
    }

    /** The party with the id (null: the first); null when there is none. */
    public @Nullable TravelParty party(@Nullable UUID id) {
        return id == null ? parties.getFirst()
                : parties.stream().filter(party -> party.id().equals(id)).findFirst().orElse(null);
    }

    /** Keeps the party in place of the one with its id, or after the others when there is none. */
    public void put(TravelParty party) {
        for (int i = 0; i < parties.size(); i++) {
            if (parties.get(i).id().equals(party.id())) {
                parties.set(i, party);
                return;
            }
        }
        parties.add(party);
    }

    /** Takes a party off the map; the first one stays. */
    public void removeParty(UUID id) {
        parties.subList(1, parties.size()).removeIf(party -> party.id().equals(id));
    }

    /** The party the PC with the character is in: the first when it is in no other. */
    public @NonNull TravelParty partyOf(UUID characterId) {
        return parties.stream().filter(party -> party.members().contains(characterId)).findFirst()
                .orElseGet(parties::getFirst);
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

    /** The side roads at a place of an array of them, as {@link #sideRoads} holds them, with the first byte lowest. */
    public static int sideRoadsAt(byte[] sideRoads, int place) {
        int roads = 0;
        for (int i = 0; i < SIDE_ROAD_BYTES; i++) {
            roads |= (sideRoads[SIDE_ROAD_BYTES * place + i] & SIX) << 8 * i;
        }
        return roads;
    }

    /** Puts side roads at a place of an array of them. */
    public static void putSideRoads(byte[] sideRoads, int place, int roads) {
        for (int i = 0; i < SIDE_ROAD_BYTES; i++) {
            sideRoads[SIDE_ROAD_BYTES * place + i] = (byte) (roads >> 8 * i & SIX);
        }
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
     * Whether a road inside {@code a} goes on inside {@code b}, which lies past {@code side}: they meet at one of the two
     * corners the hexes share. Where a river runs between them, a road that crosses it does, over a bridge, but not one
     * that runs along it, which stays on its bank.
     */
    private boolean sideRoadsMeet(int a, int b, int side) {
        boolean river = hasLine(1, a, b, side);
        // The first corner of the side is the last one as the other hex counts
        return meet(river, a, side, true, b) || meet(river, a, side, false, b);
    }

    private boolean meet(boolean river, int a, int side, boolean first, int b) {
        boolean alongA = runsAlong(a, side, first);
        boolean alongB = runsAlong(b, side + 3, !first);
        boolean otherA = comesOtherwise(a, side, first);
        boolean otherB = comesOtherwise(b, side + 3, !first);
        return river ? !alongA && !alongB && otherA && otherB : (alongA || otherA) && (alongB || otherB);
    }

    /** Whether a road runs along the side of the hex to its first corner, or its last. */
    private boolean runsAlong(int hex, int side, boolean first) {
        return hasSideRoad(hex, first ? 0 : 1, side);
    }

    /** Whether a road comes to that corner another way: along the next side round the hex, or from the middle. */
    private boolean comesOtherwise(int hex, int side, boolean first) {
        return hasSideRoad(hex, first ? 1 : 0, first ? side - 1 : side + 1)
                || hasSideRoad(hex, 2, first ? side + 1 : side + 2);
    }

    /** Whether the hex has a road of one of the {@link #SIDE_ROAD_BYTES}, at a side or corner counted from any number. */
    private boolean hasSideRoad(int hex, int kind, int number) {
        return (sideRoads[SIDE_ROAD_BYTES * hex + kind] >> Math.floorMod(number, TravelGrid.SIDES) & 1) != 0;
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
