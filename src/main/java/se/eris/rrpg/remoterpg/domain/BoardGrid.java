package se.eris.rrpg.remoterpg.domain;

/** The board's grid, as the server and the clients draw it. */
public final class BoardGrid {

    /**
     * The size of a board square in map pixels. Vision radii, object sizes and board sizes are given in squares; the
     * clients draw the grid with the same size.
     */
    public static final int SQUARE = 70;

    private BoardGrid() {
    }
}
