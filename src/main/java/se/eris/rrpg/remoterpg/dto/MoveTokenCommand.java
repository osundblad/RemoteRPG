package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.BoardPoint;

import java.util.List;
import java.util.UUID;

/**
 * Moves and turns a token; rotation is in degrees, clockwise, and null keeps the way it faces. {@code done} is true on
 * drop (persisted) and false for throttled in-flight updates. {@code waypoints} are the spots the drag goes by on its
 * way to (x, y), in order (null or empty: straight there): on a map whose walls stop the players' tokens each leg is
 * stopped as a straight drag would be, and others see a player's way while the drag is under way.
 */
public record MoveTokenCommand(UUID tokenId, double x, double y, Double rotation, boolean done,
                               @Nullable List<BoardPoint> waypoints) {

    /** A move straight to (x, y), by no waypoints. */
    public MoveTokenCommand(UUID tokenId, double x, double y, Double rotation, boolean done) {
        this(tokenId, x, y, rotation, done, null);
    }
}
