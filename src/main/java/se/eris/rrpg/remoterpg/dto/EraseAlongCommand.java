package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * Erases the parts of drawings that a sweep of the eraser touched. {@code path} is where it went, a flat list
 * x0, y0, x1, y1, ... in map pixels (one point: a click), and {@code radius} how far from it the eraser reaches.
 * {@code asPlayer} (optional) lets the GM, while looking at the board as the players do, erase like a player: only
 * from player drawings. {@code undoId} (optional) is as in {@link EraseStrokeCommand}.
 */
public record EraseAlongCommand(List<Double> path, double radius, Boolean asPlayer, UUID undoId) {

    public EraseAlongCommand(List<Double> path, double radius) {
        this(path, radius, null, null);
    }

    public EraseAlongCommand(List<Double> path, double radius, UUID undoId) {
        this(path, radius, null, undoId);
    }

    public boolean erasedAsPlayer() {
        return Boolean.TRUE.equals(asPlayer);
    }
}
