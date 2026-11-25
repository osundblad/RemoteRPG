package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.MapFloor;

import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * {@code points} is a flat list of the corners: x0, y0, x1, y1, ... in map pixels. The texture {@code imageId} repeats
 * every {@code tileSquares} squares across, turned {@code rotation} degrees, from ({@code offsetX}, {@code offsetY}) in
 * map pixels; {@code softEdge} is how many squares in from its edge the floor fades.
 */
public record FloorDto(UUID id, String name, double[] points, UUID imageId, double tileSquares, double rotation,
                       double offsetX, double offsetY, double softEdge, double opacity, int stackOrder) {

    public static FloorDto from(MapFloor f) {
        return new FloorDto(f.getId(), f.getName(), StrokeDto.points(f.getPoints()), f.getImageId(),
                f.getTileSquares(), f.getRotation(), f.getOffsetX(), f.getOffsetY(), f.getSoftEdge(), f.getOpacity(),
                f.getStackOrder());
    }

    /** The corners as boxed numbers, for an archive. */
    public List<Double> pointList() {
        return Arrays.stream(points).boxed().toList();
    }

    // An array compares by identity; two floors are the same when everything in them is.
    @Override
    public boolean equals(Object other) {
        return other instanceof FloorDto that && id.equals(that.id) && name.equals(that.name)
                && Arrays.equals(points, that.points) && imageId.equals(that.imageId)
                && tileSquares == that.tileSquares && rotation == that.rotation && offsetX == that.offsetX
                && offsetY == that.offsetY && softEdge == that.softEdge && opacity == that.opacity
                && stackOrder == that.stackOrder;
    }

    @Override
    public int hashCode() {
        return Objects.hash(id, name, Arrays.hashCode(points), imageId, tileSquares, rotation, offsetX, offsetY,
                softEdge, opacity, stackOrder);
    }

    @Override
    public String toString() {
        return "FloorDto[id=%s, name=%s, corners=%d]".formatted(id, name, points.length / 2);
    }
}
