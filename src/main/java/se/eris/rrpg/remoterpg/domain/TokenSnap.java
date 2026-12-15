package se.eris.rrpg.remoterpg.domain;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Where the GM lets tokens be put down, for everyone: anywhere, on the half-square grid (square centres, corners and
 * edge midpoints) or on whole squares (or hexes, see {@link #snap(GridShape, double, double, double)}). Token
 * positions are their centres, the squares starting at 0.
 */
public enum TokenSnap {
    /** Anywhere. */
    FREE,
    /** On the nearest square centre, corner or edge midpoint. */
    HALF,
    /**
     * On whole squares: a token an odd number of squares across (or ½) in the middle of the square the point lies in,
     * one an even number across on the nearest grid corner (see {@link TokenSize}).
     */
    GRID;

    /**
     * Where the centre of a token of {@code size} (see {@link TokenSize}) put down at (x, y) on a map with a grid of
     * {@code shape} goes. On hexes Half acts as Grid: a token lands in the middle of a hex, or one of even size where
     * three hexes meet ({@link Hexes#spot}).
     */
    public BoardPoint snap(GridShape shape, double x, double y, double size) {
        if (this == FREE) {
            return new BoardPoint(x, y);
        }
        if (shape.hexes()) {
            return Hexes.spot(shape, x, y, size);
        }
        return new BoardPoint(snap(x, size), snap(y, size));
    }

    /**
     * On squares, the coordinate (x or y, in board pixels) the centre of a token of {@code size} (see
     * {@link TokenSize}) at {@code value} is put down at.
     */
    public double snap(double value, double size) {
        return switch (this) {
            case FREE -> value;
            case HALF -> Math.round(value / (SQUARE / 2.0)) * (SQUARE / 2.0);
            case GRID -> TokenSize.across(size) % 2 == 0
                    ? Math.round(value / SQUARE) * (double) SQUARE
                    : (Math.floor(value / SQUARE) + 0.5) * SQUARE;
        };
    }
}
