package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.io.ByteArrayOutputStream;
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

    /** Whether {@code other} covers the same board with the same cells, and has the same ones set. */
    public boolean sameAs(FogGrid other) {
        return sameCells(other) && bits.equals(other.bits);
    }

    /**
     * Whether this grid covers the same board with the same cells as {@code other}, and has every cell set that
     * {@code other} has: what is explored once a PC has seen more, say.
     */
    public boolean covers(FogGrid other) {
        if (!sameCells(other)) {
            return false;
        }
        BitSet missing = (BitSet) other.bits.clone();
        missing.andNot(bits);
        return missing.isEmpty();
    }

    /**
     * The box around the cells set here that are not set in {@code before}, a cell wider on every side; the box around
     * nothing (see {@link Box}) when there is no such cell. Both cover the same board with the same cells.
     */
    public @NonNull Box moreThan(FogGrid before) {
        if (!sameCells(before)) {
            throw new IllegalArgumentException("The grids are of different boards");
        }
        BitSet more = (BitSet) bits.clone();
        more.andNot(before.bits);
        int first = more.nextSetBit(0);
        if (first < 0) {
            return Box.of(new double[0]);
        }
        int minCol = cols;
        int maxCol = -1;
        for (int i = first; i >= 0; i = more.nextSetBit(i + 1)) {
            int col = i % cols;
            minCol = Math.min(minCol, col);
            maxCol = Math.max(maxCol, col);
        }
        int minRow = first / cols;
        int maxRow = (more.length() - 1) / cols;
        return new Box(originX + (minCol - 1.0) * cell, originY + (minRow - 1.0) * cell,
                originX + (maxCol + 2.0) * cell, originY + (maxRow + 2.0) * cell);
    }

    /**
     * Some cells of a grid in a box of their own, {@code cols} by {@code rows} cells of {@code cell} pixels with the top
     * left corner at ({@code left}, {@code top}): bit {@code row * cols + col} says whether a cell is set.
     */
    public record Patch(int left, int top, int cell, int cols, int rows, BitSet bits) {

        /** The bits as a Base64 encoded little-endian array. */
        public String toBase64() {
            return Base64.getEncoder().encodeToString(bits.toByteArray());
        }

        /**
         * The cells, row by row, as how long the runs of cells that are not set and set are in turn, up to the last set
         * one: mostly far shorter than the bits, for the area a lamp lights is a run or two a row. Each length is
         * written as how much longer the run is than the one two before it (0 before the first two), since a row is
         * much as the one above it: 0, -1, 1, -2, ... as 0, 1, 2, 3, ..., in groups of seven bits, the lowest first,
         * each in a byte whose highest bit says that more follow. All of it in Base64. Null when that is longer than
         * {@link #toBase64}, as of cells set here and there: it is given up as soon as it is.
         */
        public @Nullable String toRuns() {
            // Base64 writes three bytes at a time, so runs as long as the bits, made up to threes, are no longer.
            int most = Math.ceilDiv(Math.ceilDiv(bits.length(), 8), 3) * 3;
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            int before = 0;
            int last = 0;
            int at = 0;
            for (boolean set = false; at < bits.length(); set = !set) {
                int end = set ? bits.nextClearBit(at) : bits.nextSetBit(at);
                int length = end - at;
                int longer = length - before;
                int written = longer < 0 ? -2 * longer - 1 : 2 * longer;
                for (; written > 0x7f; written >>>= 7) {
                    bytes.write(written & 0x7f | 0x80);
                }
                bytes.write(written);
                if (bytes.size() > most) {
                    return null;
                }
                before = last;
                last = length;
                at = end;
            }
            return Base64.getEncoder().encodeToString(bytes.toByteArray());
        }
    }

    /** The set cells in the smallest box that holds them, which so tells of no other cell; null when none is set. */
    public @Nullable Patch patch() {
        int minCol = cols;
        int maxCol = -1;
        for (int i = bits.nextSetBit(0); i >= 0; i = bits.nextSetBit(i + 1)) {
            minCol = Math.min(minCol, i % cols);
            maxCol = Math.max(maxCol, i % cols);
        }
        if (maxCol < 0) {
            return null;
        }
        int minRow = bits.nextSetBit(0) / cols;
        int maxRow = (bits.length() - 1) / cols;
        int width = maxCol - minCol + 1;
        BitSet inBox = new BitSet();
        for (int i = bits.nextSetBit(0); i >= 0; i = bits.nextSetBit(i + 1)) {
            inBox.set((i / cols - minRow) * width + i % cols - minCol);
        }
        return new Patch(originX + minCol * cell, originY + minRow * cell, cell, width, maxRow - minRow + 1, inBox);
    }

    private boolean sameCells(FogGrid other) {
        return originX == other.originX && originY == other.originY && cell == other.cell && cols == other.cols
                && rows == other.rows;
    }

    /** The middle of the cell containing the world position, {x, y}; of the one there would be outside the board. */
    public double @NonNull [] middleOf(double x, double y) {
        return new double[]{originX + (Math.floor((x - originX) / cell) + 0.5) * cell,
                originY + (Math.floor((y - originY) / cell) + 0.5) * cell};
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
     * means what {@link Polygon#contains} says, worked out a row at a time: where the row's center line crosses the
     * polygon's edges, sorted, and a cell is inside when an odd number of crossings lie beyond its center. That is the
     * same test, but for a whole row at once instead of every edge for every cell.
     * <p>
     * On a grid of base cells the cell the eye stands in is set too, for a token sees the square it stands on even when
     * it is pressed against a wall (its center is then never further behind the wall than a point of a base cell is
     * from its center). On a grid of larger cells it is not: there every set cell's center is in view, so that cells
     * made smaller ({@link #movedTo}) start from seen points.
     */
    public void addPolygon(double[] polygon, double ox, double oy, double radius) {
        addLit(polygon, ox, oy, radius);
        if (cell == BASE_CELL) {
            set((int) Math.floor((ox - originX) / cell), (int) Math.floor((oy - originY) / cell));
        }
    }

    /**
     * Sets every cell whose center lies inside both the polygon and the circle, as {@link #addPolygon}, but not the cell
     * the origin is in for its own sake: a lamp right behind a wall does not light the ground on the other side of it.
     */
    public void addLit(double[] polygon, double ox, double oy, double radius) {
        int minCol = Math.max(0, (int) Math.floor((ox - radius - originX) / cell));
        int maxCol = Math.min(cols - 1, (int) Math.floor((ox + radius - originX) / cell));
        int minRow = Math.max(0, (int) Math.floor((oy - radius - originY) / cell));
        int maxRow = Math.min(rows - 1, (int) Math.floor((oy + radius - originY) / cell));
        RowCrossings crossings = new RowCrossings(polygon, minRow, maxRow);
        for (int row = minRow; row <= maxRow; row++) {
            double cy = originY + (row + 0.5) * cell;
            int passed = crossings.from(row); // the crossings at or before the cell's center are before it
            int end = crossings.to(row);
            for (int col = minCol; col <= maxCol; col++) {
                double cx = originX + (col + 0.5) * cell;
                while (passed < end && crossings.xs[passed] <= cx) {
                    passed++;
                }
                double dx = cx - ox;
                double dy = cy - oy;
                if (((end - passed) & 1) == 1 && dx * dx + dy * dy <= radius * radius) {
                    set(col, row);
                }
            }
        }
    }

    /** Whether any cell is set whose center lies at most {@code distance} board pixels from the point. */
    public boolean anyBeside(double x, double y, double distance) {
        int firstCol = Math.max(0, (int) Math.floor((x - distance - originX) / cell));
        int lastCol = Math.min(cols - 1, (int) Math.floor((x + distance - originX) / cell));
        int firstRow = Math.max(0, (int) Math.floor((y - distance - originY) / cell));
        int lastRow = Math.min(rows - 1, (int) Math.floor((y + distance - originY) / cell));
        for (int row = firstRow; row <= lastRow; row++) {
            for (int col = firstCol; col <= lastCol; col++) {
                if (bits.get(row * cols + col)
                        && Math.hypot(originX + (col + 0.5) * cell - x, originY + (row + 0.5) * cell - y) <= distance) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Whether a cell well inside the polygon is set: one whose center is at least {@value #WELL_INSIDE} base cells (world
     * pixels, whatever the size of the cells) from every edge. A cell closer to it may be set for what is beyond the edge, as walls run through the middle of cells and a
     * token sees the cell it stands in. A polygon too thin to have such a cell is asked by the cells whose centers are in
     * it, and one too small for that by those its corners are in.
     */
    public boolean touches(double[] polygon) {
        int corners = polygon.length / 2;
        Box box = Box.of(polygon);
        int minRow = Math.max(0, (int) Math.floor((box.minY() - originY) / cell));
        int maxRow = Math.min(rows - 1, (int) Math.floor((box.maxY() - originY) / cell));
        int minCol = Math.max(0, (int) Math.floor((box.minX() - originX) / cell));
        int maxCol = Math.min(cols - 1, (int) Math.floor((box.maxX() - originX) / cell));
        RowCrossings crossings = new RowCrossings(polygon, minRow, maxRow);
        List<Segment> edges = Polygon.edges(polygon);
        boolean anyInside = false;
        boolean anyWellInside = false;
        boolean insideSet = false;
        for (int row = minRow; row <= maxRow; row++) {
            double cy = originY + (row + 0.5) * cell;
            int passed = crossings.from(row);
            int end = crossings.to(row);
            for (int col = minCol; col <= maxCol; col++) {
                double cx = originX + (col + 0.5) * cell;
                while (passed < end && crossings.xs[passed] <= cx) {
                    passed++;
                }
                if (((end - passed) & 1) == 0) {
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

    /**
     * Where the center line of each row from {@code minRow} to {@code maxRow} crosses the polygon's edges, each row's
     * sorted: as {@link Polygon#contains} has them, but each edge is looked at for the rows it reaches only, not for
     * every row. A field of vision has six corners for every wall near, most of its edges a hair long, so that every
     * edge for every row was most of the work of adding one.
     */
    private final class RowCrossings {

        private final int minRow;
        /** Where each row's crossings start in {@link #xs}, and after the last row's, where they end. */
        private final int[] starts;
        /** The crossings' x, row after row. */
        private final double[] xs;

        RowCrossings(double[] polygon, int minRow, int maxRow) {
            this.minRow = minRow;
            int corners = polygon.length / 2;
            int rowCount = Math.max(0, maxRow - minRow + 1);
            starts = new int[rowCount + 1];
            if (rowCount == 0) {
                xs = new double[0];
                return;
            }
            // Counted first, so that every row's crossings lie together
            for (int i = 0, j = corners - 1; i < corners; j = i++) {
                int last = lastRow(polygon, i, j, maxRow);
                for (int row = firstRow(polygon, i, j, minRow); row <= last; row++) {
                    if (Polygon.crosses(polygon, i, j, originY + (row + 0.5) * cell)) {
                        starts[row - minRow + 1]++;
                    }
                }
            }
            for (int row = 0; row < rowCount; row++) {
                starts[row + 1] += starts[row];
            }
            xs = new double[starts[rowCount]];
            int[] next = Arrays.copyOf(starts, rowCount);
            for (int i = 0, j = corners - 1; i < corners; j = i++) {
                int last = lastRow(polygon, i, j, maxRow);
                for (int row = firstRow(polygon, i, j, minRow); row <= last; row++) {
                    double y = originY + (row + 0.5) * cell;
                    if (Polygon.crosses(polygon, i, j, y)) {
                        xs[next[row - minRow]++] = Polygon.crossingX(polygon, i, j, y);
                    }
                }
            }
            for (int row = 0; row < rowCount; row++) {
                Arrays.sort(xs, starts[row], starts[row + 1]);
            }
        }

        /** The first of the row's crossings in {@link #xs}. */
        int from(int row) {
            return starts[row - minRow];
        }

        /** After the last of the row's crossings in {@link #xs}. */
        int to(int row) {
            return starts[row - minRow + 1];
        }

        /**
         * The first row, from {@code minRow}, whose center line the edge may cross: a row before those it reaches, as
         * {@link Polygon#crosses} says for each which it does cross. Every row for an edge with a corner that is no
         * number.
         */
        private int firstRow(double[] polygon, int i, int j, int minRow) {
            double top = Math.min(polygon[2 * i + 1], polygon[2 * j + 1]);
            return Double.isNaN(top) ? minRow : (int) Math.max(minRow, Math.floor(rowOf(top)) - 1);
        }

        /** The last row, to {@code maxRow}, whose center line the edge may cross: a row after those it reaches. */
        private int lastRow(double[] polygon, int i, int j, int maxRow) {
            double bottom = Math.max(polygon[2 * i + 1], polygon[2 * j + 1]);
            return Double.isNaN(bottom) ? maxRow : (int) Math.min(maxRow, Math.ceil(rowOf(bottom)) + 1);
        }

        /** The row whose center line is at {@code y}, as a number between the rows for a line between theirs. */
        private double rowOf(double y) {
            return (y - originY) / cell - 0.5;
        }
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
