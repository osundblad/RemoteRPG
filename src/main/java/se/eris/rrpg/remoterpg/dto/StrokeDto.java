package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Stroke;

import java.util.Arrays;
import java.util.List;
import java.util.UUID;

/** {@code points} is a flat list: x0, y0, x1, y1, ... in map pixel coordinates. */
public record StrokeDto(UUID id, String color, double width, List<Double> points, boolean playerDrawn) {

    public static StrokeDto from(Stroke s) {
        List<Double> points = Arrays.stream(s.getPoints().split(","))
                .map(Double::valueOf)
                .toList();
        return new StrokeDto(s.getId(), s.getColor(), s.getWidth(), points, s.isPlayerDrawn());
    }
}
