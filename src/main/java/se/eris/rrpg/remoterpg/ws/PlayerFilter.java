package se.eris.rrpg.remoterpg.ws;

import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.service.FogService;

import java.util.UUID;

/**
 * Decides what part of a board event the players may receive. Hidden things never leave the server: with fog of
 * war on, NPC tokens outside the field of vision and drawings in unexplored areas are simply not sent, and the
 * walls and secret doors are only ever sent to the game master.
 */
@Component
public class PlayerFilter {

    private final FogService fog;

    public PlayerFilter(FogService fog) {
        this.fog = fog;
    }

    /** @return the event to send to the players, or null if they should not get it */
    public BoardEvent forPlayers(UUID sessionId, BoardEvent event) {
        switch (event.type()) {
            case WALL_ADDED, WALL_UPDATED: {
                // Doors in explored areas are known to the players (also when opened, closed or revealed).
                // Walls and secret doors never are; doors elsewhere arrive with the fog update that explores them.
                WallDto wall = event.wall();
                return fog.context(sessionId).doorVisible(wall.kind(), wall.x1(), wall.y1(), wall.x2(), wall.y2())
                        ? event
                        : null;
            }
            case TOKEN_ADDED, TOKEN_MOVED, TOKEN_UPDATED: {
                FogContext context = fog.context(sessionId);
                TokenDto token = event.token();
                if (context.tokenVisible(token.type(), token.x(), token.y())) {
                    return event;
                }
                // An NPC dropped outside the field of vision disappears for the players. Drag updates are not
                // repeated for hidden tokens to avoid noise.
                return event.type() == EventType.TOKEN_MOVED && event.settled()
                        ? BoardEvent.tokenRemoved(token.id())
                        : null;
            }
            case STROKE_ADDED:
                return fog.context(sessionId).strokeVisible(event.stroke().points()) ? event : null;
            default:
                return event;
        }
    }
}
