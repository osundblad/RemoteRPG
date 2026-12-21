package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;

import java.util.Arrays;
import java.util.Base64;
import java.util.BitSet;
import java.util.List;

/**
 * A coarse bitmap over the board in world pixels, starting at the board's top left corner {@code (originX,
 * originY)}. Cells are about 14 px (a fifth of a board square); on very large maps the cells grow so a bitmap never
 * exceeds {@value #MAX_CELLS} bits. What players may know is measured in world pixels ({@link #BASE_CELL} and its
 * fractions), never in cells, so a large board's coarser cells widen no allowance.
 */
public final class FogGrid {

    public static final int BASE_CELL = 14;
    static final int MAX_CELLS = 100_000;
    /**
     * How far from a polygon's edges a cell's center must be to count as inside it alone, in {@link #BASE_CELL base
     * cells} (world pixels), whatever the size of this grid's cells.
     */
    static final double WELL_INSIDE = 0.75;
    /** How far a point of a base cell can be from its center, as a token's own base cell's center can be from it. */
    private static final double OWN_CELL = BASE_CELL / Math.sqrt(2);

    private final int originX;
    private final int originY;
    private final int cell;
    private final int cols;
    private final int rows;
    private final BitSet bits;

    private FogGrid(int originX, int originY, int cell, int cols, int rows, BitSet bits) {
        this.originX = originX;
        this.originY = originY;
        this.cell = cell;
        this.cols = cols;
        this.rows = rows;
        this.bits = bits;
    }

    private static int cellSizeFor(int width, int height) {
        int cell = BASE_CELL;
        while ((long) count(width, cell) * count(height, cell) > MAX_CELLS) {
            cell = (int) Math.ceil(cell * 1.25);
        }
        return cell;
    }

    public static @NonNull FogGrid empty(int originX, int originY, int width, int height) {
        int cell = cellSizeFor(width, height);
        return new FogGrid(originX, originY, cell, count(width, cell), count(height, cell), new BitSet());
    }

    public static @NonNull FogGrid fromBytes(int originX, int originY, int width, int height, byte[] data) {
        int cell = cellSizeFor(width, height);
        return new FogGrid(originX, originY, cell, count(width, cell), count(height, cell), BitSet.valueOf(data));
    }

    private static int count(int length, int cell) {
        return (length + cell - 1) / cell;
    }

    public @NonNull FogGrid copy() {
        return new FogGrid(originX, originY, cell, cols, rows, (BitSet) bits.clone());
    }

    /**
     * This grid carried over to a board that covers another area, so that what is set never grows, whatever the cells'
     * sizes. When the cells keep their size or grow (a board past {@value #MAX_CELLS} cells), a cell is set when every
     * cell of the old grid that it overlaps is set: with the same size and a shift of a whole number of cells each new
     * cell is one old cell, so that is exact, and otherwise a cell only partly set is left out.
     * <p>
     * When the cells shrink, a set old cell says only that its center was seen: a wall may run through it, with the
     * part beyond the wall unseen, and a passage narrower than a cell may run between two set cells without any of it
     * seen. So a new cell is then set only when it holds the center of a set old cell, its own center is as close to
     * that one as a point of a base cell is to the base cell's center, and every old cell it overlaps is set too (so it
     * reaches into no cell nobody saw). A cell set on a grid of larger cells by {@link #addPolygon} has its center in
     * view, so from such a grid the new center lies no further behind a wall than a token's own base cell's center
     * can. A grid that grew from base cells holds centers less than 5 px behind a wall; one made smaller time after
     * time may hold some a little further behind, each time adding at most half of what its cells lost.
     */
    public FogGrid movedTo(int newOriginX, int newOriginY, int width, int height) {
        FogGrid moved = empty(newOriginX, newOriginY, width, height);
        if (moved.cell < cell) {
            for (int i = bits.nextSetBit(0); i >= 0 && i < cols * rows; i = bits.nextSetBit(i + 1)) {
                double x = originX + (i % cols + 0.5) * cell;
                double y = originY + (i / cols + 0.5) * cell;
                int col = (int) Math.floor((x - newOriginX) / moved.cell);
                int row = (int) Math.floor((y - newOriginY) / moved.cell);
                long left = (long) newOriginX + (long) col * moved.cell - originX;
                long top = (long) newOriginY + (long) row * moved.cell - originY;
                if (Math.hypot(newOriginX + (col + 0.5) * moved.cell - x, newOriginY + (row + 0.5) * moved.cell - y)
                        <= OWN_CELL
                        && allSet((int) Math.floorDiv(left, cell), (int) Math.floorDiv(left + moved.cell - 1, cell),
                        (int) Math.floorDiv(top, cell), (int) Math.floorDiv(top + moved.cell - 1, cell))) {
                    moved.set(col, row);
                }
            }
            return moved;
        }
        for (int row = 0; row < moved.rows; row++) {
            long top = (long) newOriginY + (long) row * moved.cell - originY;
            int firstRow = (int) Math.floorDiv(top, cell);
            int lastRow = (int) Math.floorDiv(top + moved.cell - 1, cell);
            for (int col = 0; col < moved.cols; col++) {
                long left = (long) newOriginX + (long) col * moved.cell - originX;
                if (allSet((int) Math.floorDiv(left, cell), (int) Math.floorDiv(left + moved.cell - 1, cell),
                        firstRow, lastRow)) {
                    moved.set(col, row);
                }
            }
        }
        return moved;
    }

    /** Whether every cell from {@code (firstCol, firstRow)} to {@code (lastCol, lastRow)} is set; false off the grid. */
    private boolean allSet(int firstCol, int lastCol, int firstRow, int lastRow) {
        for (int row = firstRow; row <= lastRow; row++) {
            for (int col = firstCol; col <= lastCol; col++) {
                if (!get(col, row)) {
                    return false;
                }
            }
        }
        return true;
    }

    /** A grid of the same cells with none set. */
    public @NonNull FogGrid emptied() {
        return new FogGrid(originX, originY, cell, cols, rows, new BitSet());
    }

    /** Keeps only the cells set in {@code other} too, which must cover the same board. */
    public void and(FogGrid other) {
        bits.and(other.bits);
    }

    /** Adds all cells set in {@code other}, which must cover the same board. */
    public void or(FogGrid other) {
        bits.or(other.bits);
    }

    /** Whether the cell containing the world position is set; false outside the board. */
    public boolean at(double x, double y) {
        int col = (int) Math.floor((x - originX) / cell);
        int row = (int) Math.floor((y - originY) / cell);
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

    /**
     * Sets every cell whose center lies inside both the polygon and the circle around the origin. Inside the polygon
     * means what {@link Visibility#contains} says, worked out a row at a time: where the row's center line crosses the
     * polygon's edges, sorted, and a cell is inside when an odd number of crossings lie beyond its center. That is the
     * same test, but for a whole row at once instead of every edge for every cell.
     * <p>
     * On a grid of base cells the cell the eye stands in is set too, for a token sees the square it stands on even when
     * it is pressed against a wall (its center is then never further behind the wall than a point of a base cell is
     * from its centre). On a grid of larger cells it is not: there every set cell's center is in view, so that cells
     * made smaller ({@link #movedTo}) start from seen points.
     */
    public void addPolygon(double[] polygon, double ox, double oy, double radius) {
        int minCol = Math.max(0, (int) Math.floor((ox - radius - originX) / cell));
        int maxCol = Math.min(cols - 1, (int) Math.floor((ox + radius - originX) / cell));
        int minRow = Math.max(0, (int) Math.floor((oy - radius - originY) / cell));
        int maxRow = Math.min(rows - 1, (int) Math.floor((oy + radius - originY) / cell));
        double[] crossings = new double[polygon.length / 2];
        for (int row = minRow; row <= maxRow; row++) {
            double cy = originY + (row + 0.5) * cell;
            int count = crossings(polygon, cy, crossings);
            int passed = 0; // the crossings at or before the cell's center
            for (int col = minCol; col <= maxCol; col++) {
                double cx = originX + (col + 0.5) * cell;
                while (passed < count && crossings[passed] <= cx) {
                    passed++;
                }
                double dx = cx - ox;
                double dy = cy - oy;
                if (((count - passed) & 1) == 1 && dx * dx + dy * dy <= radius * radius) {
                    set(col, row);
                }
            }
        }
        if (cell == BASE_CELL) {
            set((int) Math.floor((ox - originX) / cell), (int) Math.floor((oy - originY) / cell));
        }
    }

    /**
     * Whether a cell well inside the polygon is set: one whose center is at least {@value #WELL_INSIDE} base cells (world
     * pixels, whatever the size of the cells) from every edge. A cell closer to it may be set for what is beyond the edge, as walls run through the middle of cells and a
     * token sees the cell it stands in. A polygon too thin to have such a cell is asked by the cells whose centers are in
     * it, and one too small for that by those its corners are in.
     */
    public boolean touches(double[] polygon) {
        int corners = polygon.length / 2;
        double minX = Double.POSITIVE_INFINITY;
        double maxX = Double.NEGATIVE_INFINITY;
        double minY = Double.POSITIVE_INFINITY;
        double maxY = Double.NEGATIVE_INFINITY;
        for (int i = 0; i < corners; i++) {
            minX = Math.min(minX, polygon[2 * i]);
            maxX = Math.max(maxX, polygon[2 * i]);
            minY = Math.min(minY, polygon[2 * i + 1]);
            maxY = Math.max(maxY, polygon[2 * i + 1]);
        }
        int minRow = Math.max(0, (int) Math.floor((minY - originY) / cell));
        int maxRow = Math.min(rows - 1, (int) Math.floor((maxY - originY) / cell));
        int minCol = Math.max(0, (int) Math.floor((minX - originX) / cell));
        int maxCol = Math.min(cols - 1, (int) Math.floor((maxX - originX) / cell));
        double[] crossings = new double[corners];
        List<Segment> edges = Polygon.edges(polygon);
        boolean anyInside = false;
        boolean anyWellInside = false;
        boolean insideSet = false;
        for (int row = minRow; row <= maxRow; row++) {
            double cy = originY + (row + 0.5) * cell;
            int count = crossings(polygon, cy, crossings);
            int passed = 0;
            for (int col = minCol; col <= maxCol; col++) {
                double cx = originX + (col + 0.5) * cell;
                while (passed < count && crossings[passed] <= cx) {
                    passed++;
                }
                if (((count - passed) & 1) == 0) {
                    continue;
                }
                anyInside = true;
                boolean set = bits.get(row * cols + col);
                insideSet |= set;
                // Once the polygon is known to have cells well inside it, only those set need a closer look.
                if ((set || !anyWellInside) && wellInside(edges, cx, cy)) {
                    if (set) {
                        return true;
                    }
                    anyWellInside = true;
                }
            }
        }
        if (anyWellInside || anyInside) {
            return !anyWellInside && insideSet;
        }
        for (int i = 0; i < corners; i++) {
            if (at(polygon[2 * i], polygon[2 * i + 1])) {
                return true;
            }
        }
        return false;
    }

    private boolean wellInside(List<Segment> edges, double x, double y) {
        double least = WELL_INSIDE * BASE_CELL * WELL_INSIDE * BASE_CELL;
        for (Segment edge : edges) {
            if (edge.distanceSquaredTo(x, y) < least) {
                return false;
            }
        }
        return true;
    }

    /**
     * Whether a cell is set at points along the line from ({@code x1}, {@code y1}) to ({@code x2}, {@code y2}), both
     * ends too, about a cell apart (one step for a line shorter than a cell), each moved by
     * ({@code offsetX}, {@code offsetY}).
     */
    public boolean anyAlong(double x1, double y1, double x2, double y2, double offsetX, double offsetY) {
        double dx = x2 - x1;
        double dy = y2 - y1;
        int samples = Math.max(1, (int) Math.ceil(Math.hypot(dx, dy) / cell));
        for (int i = 0; i <= samples; i++) {
            double t = (double) i / samples;
            if (at(x1 + dx * t + offsetX, y1 + dy * t + offsetY)) {
                return true;
            }
        }
        return false;
    }

    /** Where the line at {@code y} crosses the polygon's edges, sorted, into {@code crossings}; how many there are. */
    private static int crossings(double[] polygon, double y, double[] crossings) {
        int count = 0;
        int corners = polygon.length / 2;
        for (int i = 0, j = corners - 1; i < corners; j = i++) {
            double xi = polygon[2 * i];
            double yi = polygon[2 * i + 1];
            double xj = polygon[2 * j];
            double yj = polygon[2 * j + 1];
            if ((yi > y) != (yj > y)) {
                crossings[count++] = (xj - xi) * (y - yi) / (yj - yi) + xi; // as Visibility.contains has it
            }
        }
        Arrays.sort(crossings, 0, count);
        return count;
    }

    public byte[] toBytes() {
        return bits.toByteArray();
    }

    public String toBase64() {
        return Base64.getEncoder().encodeToString(bits.toByteArray());
    }

    public int originX() {
        return originX;
    }

    public int originY() {
        return originY;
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
