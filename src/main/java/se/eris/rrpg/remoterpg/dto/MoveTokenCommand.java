package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.BoardPoint;

import java.util.List;
import java.util.UUID;

/**
 * Moves and turns a token; rotation is in degrees, clockwise, and null keeps the way it faces. {@code done} is true on
 * drop (persisted) and false for throttled in-flight updates. {@code waypoints} are the spots the drag goes by on its
 * way to (x, y), in order (null or empty: straight there): on a map whose walls stop the players' tokens each leg is
 * stopped as a straight drag would be, and others see a player's way while the drag is under way. {@code wallsStop} is
 * a GM's choice that walls stop this move as they stop the players' (null: they do not); for a player it says nothing,
 * as the map decides. {@code placed} is that the token is put where it lands rather than walked there (a move undone or
 * redone, or a PC the GM takes out of the area new PCs are put in), so nothing is explored on its way.
 */
public record MoveTokenCommand(UUID tokenId, double x, double y, Double rotation, boolean done,
                               @Nullable List<BoardPoint> waypoints, @Nullable Boolean wallsStop,
                               @Nullable Boolean placed) {

    /** A drag by waypoints, with nothing else said. */
    public MoveTokenCommand(UUID tokenId, double x, double y, Double rotation, boolean done,
                            @Nullable List<BoardPoint> waypoints) {
        this(tokenId, x, y, rotation, done, waypoints, null, null);
    }

    /** A move straight to (x, y), by no waypoints. */
    public MoveTokenCommand(UUID tokenId, double x, double y, Double rotation, boolean done) {
        this(tokenId, x, y, rotation, done, null);
    }
}
