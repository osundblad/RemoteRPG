package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * A new drawing. {@code asPlayer} (optional) lets the GM, while looking at the board as the players do, draw like a
 * player: the line is kept as a player drawing. Players' drawings are always player drawings. {@code id} (optional) is
 * the id the client made for it, so it can erase it again to undo drawing it.
 */
public record AddStrokeCommand(String color, double width, List<Double> points, Boolean asPlayer, UUID id) {

    public AddStrokeCommand(String color, double width, List<Double> points) {
        this(color, width, points, null, null);
    }

    public AddStrokeCommand(String color, double width, List<Double> points, Boolean asPlayer) {
        this(color, width, points, asPlayer, null);
    }

    public boolean drawnAsPlayer() {
        return Boolean.TRUE.equals(asPlayer);
    }
}
