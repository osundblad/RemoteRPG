package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * A new drawing. {@code asPlayer} (optional) lets the GM, while looking at the board as the players do, draw like a
 * player: the line is kept as a player drawing. Players' drawings are always player drawings.
 */
public record AddStrokeCommand(String color, double width, List<Double> points, Boolean asPlayer) {

    public AddStrokeCommand(String color, double width, List<Double> points) {
        this(color, width, points, null);
    }

    public boolean drawnAsPlayer() {
        return Boolean.TRUE.equals(asPlayer);
    }
}
