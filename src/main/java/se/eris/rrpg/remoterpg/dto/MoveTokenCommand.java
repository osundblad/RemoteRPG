package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** {@code done} is true on drop (persisted) and false for throttled in-flight updates. */
public record MoveTokenCommand(UUID tokenId, double x, double y, boolean done) {
}
