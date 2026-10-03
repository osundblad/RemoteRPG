package se.eris.rrpg.remoterpg.fog;

import java.util.Base64;
import java.util.BitSet;

/**
 * A coarse bitmap over the board in world pixels. Cells are about 14 px (a fifth of a board square); on very
 * large maps the cells grow so a bitmap never exceeds {@value #MAX_CELLS} bits.
 */
public final class FogGrid {

    public static final int BASE_CELL = 14;
    static final int MAX_CELLS = 100_000;

    private final int cell;
    private final int cols;
    private final int rows;
    private final BitSet bits;

    private FogGrid(int cell, int cols, int rows, BitSet bits) {
        this.cell = cell;
        this.cols = cols;
        this.rows = rows;
        this.bits = bits;
    }

    public static int cellSizeFor(int width, int height) {
        int cell = BASE_CELL;
        while ((long) count(width, cell) * count(height, cell) > MAX_CELLS) {
            cell = (int) Math.ceil(cell * 1.25);
        }
        return cell;
    }

    public static FogGrid empty(int width, int height) {
        int cell = cellSizeFor(width, height);
        return new FogGrid(cell, count(width, cell), count(height, cell), new BitSet());
    }

    public static FogGrid fromBytes(int width, int height, byte[] data) {
        int cell = cellSizeFor(width, height);
        return new FogGrid(cell, count(width, cell), count(height, cell), BitSet.valueOf(data));
    }

    private static int count(int length, int cell) {
        return (length + cell - 1) / cell;
    }

    public FogGrid copy() {
        return new FogGrid(cell, cols, rows, (BitSet) bits.clone());
    }

    /** Adds all cells set in {@code other}, which must cover the same board. */
    public void or(FogGrid other) {
        bits.or(other.bits);
    }

    /** Whether the cell containing the world position is set; false outside the board. */
    public boolean at(double x, double y) {
        int col = (int) Math.floor(x / cell);
        int row = (int) Math.floor(y / cell);
        return get(col, row);
    }

    public boolean get(int col, int row) {
        return col >= 0 && col < cols && row >= 0 && row < rows && bits.get(row * cols + col);
    }

    private void set(int col, int row) {
        if (col >= 0 && col < cols && row >= 0 && row < rows) {
            bits.set(row * cols + col);
        }
    }

    /** Sets every cell whose centre lies inside both the polygon and the circle around the origin. */
    public void addPolygon(double[] polygon, double ox, double oy, double radius) {
        int minCol = Math.max(0, (int) Math.floor((ox - radius) / cell));
        int maxCol = Math.min(cols - 1, (int) Math.floor((ox + radius) / cell));
        int minRow = Math.max(0, (int) Math.floor((oy - radius) / cell));
        int maxRow = Math.min(rows - 1, (int) Math.floor((oy + radius) / cell));
        for (int row = minRow; row <= maxRow; row++) {
            double cy = (row + 0.5) * cell;
            for (int col = minCol; col <= maxCol; col++) {
                double cx = (col + 0.5) * cell;
                double dx = cx - ox;
                double dy = cy - oy;
                if (dx * dx + dy * dy <= radius * radius && Visibility.contains(polygon, cx, cy)) {
                    set(col, row);
                }
            }
        }
        // A token always sees the square it stands on, even when it is pressed against a wall.
        set((int) Math.floor(ox / cell), (int) Math.floor(oy / cell));
    }

    public byte[] toBytes() {
        return bits.toByteArray();
    }

    public String toBase64() {
        return Base64.getEncoder().encodeToString(bits.toByteArray());
    }

    public int cell() {
        return cell;
    }

    public int cols() {
        return cols;
    }

    public int rows() {
        return rows;
    }

    public int cardinality() {
        return bits.cardinality();
    }
}
