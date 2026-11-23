package se.eris.rrpg.remoterpg.domain;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Where the GM lets tokens be put down, for everyone: anywhere, on the half-square grid (square centres, corners and
 * edge midpoints) or in the middle of a square. Token positions are their centres, the squares starting at 0.
 */
public enum TokenSnap {
    /** Anywhere. */
    FREE,
    /** On the nearest square centre, corner or edge midpoint. */
    HALF,
    /** In the middle of the square the point lies in. */
    GRID;

    /** The coordinate (x or y, in board pixels) a token centre at {@code value} is put down at. */
    public double snap(double value) {
        return switch (this) {
            case FREE -> value;
            case HALF -> Math.round(value / (SQUARE / 2.0)) * (SQUARE / 2.0);
            case GRID -> (Math.floor(value / SQUARE) + 0.5) * SQUARE;
        };
    }
}
