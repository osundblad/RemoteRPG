package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Moves and turns an object; rotation is in degrees, clockwise. {@code done} is false for in-flight drag updates that
 * should not be persisted yet.
 */
public record MoveObjectCommand(UUID objectId, double x, double y, double rotation, boolean done) {
}
