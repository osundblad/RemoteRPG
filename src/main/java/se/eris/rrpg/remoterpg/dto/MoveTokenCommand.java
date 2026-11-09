package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Moves and turns a token; rotation is in degrees, clockwise, and null keeps the way it faces. {@code done} is true on
 * drop (persisted) and false for throttled in-flight updates.
 */
public record MoveTokenCommand(UUID tokenId, double x, double y, Double rotation, boolean done) {

    /** Moves the token without turning it. */
    public MoveTokenCommand(UUID tokenId, double x, double y, boolean done) {
        this(tokenId, x, y, null, done);
    }
}
