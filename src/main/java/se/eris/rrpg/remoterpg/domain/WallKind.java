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
    WINDOW
}
