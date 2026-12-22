package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

/** A point on the board, in board pixels. */
public record BoardPoint(double x, double y) {

    /** How far it is to {@code other}, in board pixels. */
    public double distanceTo(BoardPoint other) {
        return Math.hypot(x - other.x, y - other.y);
    }

    /** The point {@code t} of the way from it to {@code other}: itself at 0, {@code other} at 1. */
    public @NonNull BoardPoint towards(BoardPoint other, double t) {
        return new BoardPoint(x + (other.x - x) * t, y + (other.y - y) * t);
    }
}
