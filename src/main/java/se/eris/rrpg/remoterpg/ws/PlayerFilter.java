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
 * Decides what part of a board event the players may receive. Hidden things never leave the server: nothing
 * on a map the GM has not revealed, and with fog of war on, NPC tokens outside the field of vision and drawings
 * in unexplored areas are simply not sent; neither are walls and doors there. Secret doors the players have not
 * found yet are sent to them disguised as plain walls.
 */
@Component
public class PlayerFilter {

    private final FogService fog;

    public PlayerFilter(FogService fog) {
        this.fog = fog;
    }

    /** @return the event to send to the players, or null if they should not get it */
    public BoardEvent forPlayers(BoardEvent event) {
        switch (event.type()) {
            // Players only know about revealed maps. A map that just got hidden disappears from their tabs.
            case MAP_ADDED:
                return event.map().revealed() ? event : null;
            case MAP_UPDATED:
                return event.map().revealed() ? event : BoardEvent.mapRemoved(event.mapId());
            case MAP_REMOVED, SETTINGS_CHANGED, PARTICIPANT_JOINED,
                 PARTICIPANT_CONNECTED, PARTICIPANT_AWAY, PARTICIPANT_DISCONNECTED, PARTICIPANT_REMOVED:
                return event;
            // GM-view messages are routed on their own; they must never ride the normal broadcast to players.
            case GM_VIEW_REQUEST, GM_VIEW:
                return null;
            default:
                break;
        }
        UUID mapId = event.mapId();
        if (!fog.isRevealed(mapId)) {
            return null;
        }
        switch (event.type()) {
            case WALL_ADDED, WALL_UPDATED: {
                // Walls and doors in explored areas are known to the players (also when opened, closed or
                // revealed); those elsewhere arrive with the fog update that explores them. Secret doors the players
                // have not found yet reach them as plain walls.
                WallDto wall = fog.context(mapId).playerView(event.wall());
                if (wall == null) {
                    return null;
                }
                return event.type() == EventType.WALL_ADDED
                        ? BoardEvent.wallAdded(mapId, wall)
                        : BoardEvent.wallUpdated(mapId, wall);
            }
            case TOKEN_ADDED, TOKEN_MOVED, TOKEN_UPDATED: {
                FogContext context = fog.context(mapId);
                TokenDto token = event.token();
                if (context.tokenVisible(token.type(), token.x(), token.y())) {
                    // Players never see the GM's private description.
                    return switch (event.type()) {
                        case TOKEN_ADDED -> BoardEvent.tokenAdded(mapId, token.redacted());
                        case TOKEN_UPDATED -> BoardEvent.tokenUpdated(mapId, token.redacted());
                        default -> BoardEvent.tokenMoved(mapId, token.redacted(), event.settled());
                    };
                }
                // An NPC dropped outside the field of vision disappears for the players. Drag updates are not
                // repeated for hidden tokens to avoid noise.
                return event.type() == EventType.TOKEN_MOVED && event.settled()
                        ? BoardEvent.tokenRemoved(mapId, token.id())
                        : null;
            }
            case STROKE_ADDED:
                return fog.context(mapId).strokeVisible(event.stroke().playerDrawn(), event.stroke().points()) ? event : null;
            case NOTE_ADDED:
                // A hidden note does not exist for players; a revealed one arrives without its GM section.
                return event.note().revealed() ? BoardEvent.noteAdded(mapId, event.note().redacted()) : null;
            case NOTE_MOVED:
                return event.note().revealed() ? BoardEvent.noteMoved(mapId, event.note().redacted(), event.settled()) : null;
            case NOTE_UPDATED:
                // Unrevealing a note makes it disappear for players, just like hiding a map.
                return event.note().revealed()
                        ? BoardEvent.noteUpdated(mapId, event.note().redacted())
                        : BoardEvent.noteRemoved(mapId, event.note().id());
            default:
                return event;
        }
    }
}
