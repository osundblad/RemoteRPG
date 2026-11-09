package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.WallKind;

import java.util.List;

/** Several segments of one kind and color at once, such as a circle wall. {@code color} is optional ({@code #rrggbb}). */
public record AddWallsCommand(List<WallSegment> segments, WallKind kind, String color) {

    public record WallSegment(double x1, double y1, double x2, double y2) {
    }
}
