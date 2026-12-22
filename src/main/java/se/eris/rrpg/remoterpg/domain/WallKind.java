package se.eris.rrpg.remoterpg.domain;

public enum WallKind {
    /** Solid; only the GM ever sees it. */
    WALL,
    /** Seen by players once the area is explored; blocks vision until the GM opens it. */
    DOOR,
    /**
     * Blocks vision like a wall and is hidden from players until the GM reveals it. A revealed secret door behaves
     * like a DOOR (players see it, it can be opened and closed) but stays marked as secret.
     */
    SECRET_DOOR,
    /**
     * Seen by players once the area is explored, like a DOOR. Open (no shutters or curtains) it lets vision through;
     * closed it blocks vision until the GM opens it.
     */
    WINDOW;

    /** Whether it is a door or a window, which players see once the area is explored. */
    public boolean isDoorOrWindow() {
        return this == DOOR || this == WINDOW;
    }

    /**
     * Whether a wall of this kind can be opened and closed: a door, a window, or a secret door once it is revealed
     * ({@code revealed}, which only matters for secret doors).
     */
    public boolean opens(boolean revealed) {
        return isDoorOrWindow() || (this == SECRET_DOOR && revealed);
    }

    /** Whether a wall of this kind stops the PCs' sight: everything but an open door or window ({@code open}). */
    public boolean blocksVision(boolean revealed, boolean open) {
        return !opens(revealed) || !open;
    }
}
