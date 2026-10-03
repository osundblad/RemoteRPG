package se.eris.rrpg.remoterpg.domain;

public enum WallKind {
    /** Solid; only the GM ever sees it. */
    WALL,
    /** Seen by players once the area is explored; blocks vision until the GM opens it. */
    DOOR,
    /** Blocks vision like a wall and is hidden from players until the GM reveals it, which turns it into a DOOR. */
    SECRET_DOOR
}
