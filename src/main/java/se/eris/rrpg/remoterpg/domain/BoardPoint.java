package se.eris.rrpg.remoterpg.domain;

/** A point on the board, in board pixels. */
public record BoardPoint(double x, double y) {

    /** How far it is to {@code other}, in board pixels. */
    public double distanceTo(BoardPoint other) {
        return Math.hypot(x - other.x, y - other.y);
    }
}
