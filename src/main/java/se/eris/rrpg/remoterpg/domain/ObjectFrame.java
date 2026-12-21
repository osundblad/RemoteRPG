package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Where an object lies on the board: its center (board pixels), its rotation (degrees clockwise) and its size
 * (squares, before turning). The walls of an object are placed in its frame: a point is known by where it lies
 * across the object's width and height, so the walls follow when the object is moved, turned or resized.
 */
public record ObjectFrame(double x, double y, double rotation, double width, double height) {

    public static @NonNull ObjectFrame of(MapObject object) {
        return new ObjectFrame(object.getX(), object.getY(), object.getRotation(), object.getWidth(),
                object.getHeight());
    }

    /**
     * The board point as fractions of the object's width and height from its center, along its sides: (0.5, 0) is the
     * middle of its right side before turning, wherever it is turned.
     */
    public double @NonNull [] toObject(double boardX, double boardY) {
        double radians = Math.toRadians(rotation);
        double cos = Math.cos(radians);
        double sin = Math.sin(radians);
        double dx = boardX - x;
        double dy = boardY - y;
        return new double[]{(dx * cos + dy * sin) / (width * SQUARE), (-dx * sin + dy * cos) / (height * SQUARE)};
    }

    /** The board point at fractions of the object's width and height from its center (see {@link #toObject}). */
    public double[] toBoard(double alongWidth, double alongHeight) {
        return toBoard(alongWidth, alongHeight, SQUARE);
    }

    /** As {@link #toBoard(double, double)} with squares of {@code squareSize} board pixels. */
    double @NonNull [] toBoard(double alongWidth, double alongHeight, double squareSize) {
        double radians = Math.toRadians(rotation);
        double cos = Math.cos(radians);
        double sin = Math.sin(radians);
        double u = alongWidth * width * squareSize;
        double v = alongHeight * height * squareSize;
        return new double[]{x + u * cos - v * sin, y + u * sin + v * cos};
    }

    /** Where a board point that lies on the object in frame {@code before} lies on it in this frame. */
    public double[] follow(ObjectFrame before, double boardX, double boardY) {
        double[] onObject = before.toObject(boardX, boardY);
        return toBoard(onObject[0], onObject[1]);
    }
}
