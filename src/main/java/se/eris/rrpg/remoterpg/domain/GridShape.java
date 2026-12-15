package se.eris.rrpg.remoterpg.domain;

/**
 * The shape of a map's grid: squares, or hexes as wide as a square across their flat sides (see {@link Hexes}), so a
 * length in squares is as long in hexes.
 */
public enum GridShape {
    /** Squares, as every map had before hexes. */
    SQUARES,
    /** Hexes with a flat side at the top, in columns. */
    HEX_FLAT,
    /** Hexes with a corner at the top, in rows. */
    HEX_POINTY;

    /** Whether the grid is made of hexes. */
    public boolean hexes() {
        return this != SQUARES;
    }
}
