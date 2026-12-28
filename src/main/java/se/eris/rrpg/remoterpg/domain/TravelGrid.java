package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Hexes.Hex;

import java.util.List;

/**
 * The hexes of a travel map, {@code columns} by {@code rows}, numbered row by row from the top left one, 0. Every second
 * column (flat top) or row (pointy top) lies half a hex further on, as {@link Hexes} lays them out.
 *
 * <p>What lies between two hexes, a river along their side or a road from middle to middle, belongs to one of them: the
 * one the other lies from in one of the {@link #DIRECTIONS}.
 */
public record TravelGrid(GridShape shape, int columns, int rows) {

    public static final int MIN_SIDE = 5;
    public static final int MAX_SIDE = 100;

    /** The directions of the neighbors whose sides are the hex's own: three of the six, the others being opposite. */
    public static final List<Hex> DIRECTIONS = List.of(new Hex(1, 0), new Hex(0, 1), new Hex(-1, 1));

    /** How many sides a hex has, numbered round it: the first are those towards the {@link #DIRECTIONS}. */
    public static final int SIDES = 6;

    /** How many hexes there are. */
    public int size() {
        return columns * rows;
    }

    /** The hex with the number, by its axial coordinates. */
    public @NonNull Hex hex(int index) {
        int column = index % columns;
        int row = index / columns;
        return shape == GridShape.HEX_FLAT
                ? new Hex(row - Math.floorDiv(column, 2), column)
                : new Hex(column - Math.floorDiv(row, 2), row);
    }

    /** The number of the hex, or -1 when it is not on the map. */
    public int index(Hex hex) {
        int along = hex.q() + Math.floorDiv(hex.r(), 2);
        int column = shape == GridShape.HEX_FLAT ? hex.r() : along;
        int row = shape == GridShape.HEX_FLAT ? along : hex.r();
        return column < 0 || row < 0 || column >= columns || row >= rows ? -1 : row * columns + column;
    }

    /**
     * The number of the hex next to {@code index} past one of its {@link #SIDES}, or -1 past the map's edge: in one of the
     * {@link #DIRECTIONS}, or, from {@code DIRECTIONS.size()} on, opposite to them.
     */
    public int next(int index, int direction) {
        Hex from = hex(index);
        Hex step = DIRECTIONS.get(direction % DIRECTIONS.size());
        int way = direction < DIRECTIONS.size() ? 1 : -1;
        return index(new Hex(from.q() + way * step.q(), from.r() + way * step.r()));
    }

    /** The numbers of the hexes at most {@code steps} from {@code index}, itself among them, that are on the map. */
    public @NonNull List<Integer> around(int index, int steps) {
        return Hexes.within(hex(index), steps).stream().map(this::index).filter(hex -> hex >= 0).toList();
    }

    /** How wide the map is, in board pixels. */
    public int width() {
        return (int) Math.ceil(shape == GridShape.HEX_FLAT ? down(columns) : across(columns, rows));
    }

    /** How high the map is, in board pixels. */
    public int height() {
        return (int) Math.ceil(shape == GridShape.HEX_FLAT ? across(rows, columns) : down(rows));
    }

    /** The length of {@code count} hexes side by side, every second of the {@code lines} of them half a hex further on. */
    private static double across(int count, int lines) {
        return Hexes.WIDTH * (count + (lines > 1 ? 0.5 : 0));
    }

    /** The length of {@code count} lines of hexes. */
    private static double down(int count) {
        return 2 * Hexes.RADIUS + Hexes.ROW * (count - 1);
    }
}
