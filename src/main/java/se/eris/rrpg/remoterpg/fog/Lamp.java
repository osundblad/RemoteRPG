package se.eris.rrpg.remoterpg.fog;

/**
 * A light that is lit on a dark map: where it stands and how far it reaches, in board pixels, whether what blocks the
 * view stops it, and whether a PC carries it. A PC's lights the cell the PC stands in even when a wall runs between it and
 * the cell's middle, as the PC sees that cell; any other lights only what it shines on, so that one right behind a wall
 * does not show on this side of it.
 */
public record Lamp(double x, double y, double radius, boolean shadows, boolean carriedByPc) {

    /** A light that no PC carries. */
    public Lamp(double x, double y, double radius, boolean shadows) {
        this(x, y, radius, shadows, false);
    }
}
