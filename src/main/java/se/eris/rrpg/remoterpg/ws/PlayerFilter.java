package se.eris.rrpg.remoterpg.ws;

import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.service.FogService;

import java.util.UUID;

/**
 * Decides what part of a board event the players may receive. Hidden things never leave the server: nothing
 * on a map the GM has not revealed, and with fog of war on, NPC tokens outside the field of vision and drawings
 * and floors in unexplored areas are simply not sent; neither are walls and doors there. Secret doors the players have not
 * found yet are sent to them disguised as plain walls. Where the GM keeps them to themselves, the turns left on the
 * tokens' states are left out.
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
            // Players only know about revealed maps: of a hidden one they hear nothing, not even that it changed. A map
            // they knew that got hidden or deleted disappears from their tabs.
            case MAP_ADDED:
                return event.map().revealed() ? event : null;
            case MAP_UPDATED:
                if (event.map().revealed()) {
                    return event;
                }
                return event.playersKnew() ? BoardEvent.mapRemoved(event.mapId(), true) : null;
            case MAP_REMOVED:
                return event.playersKnew() ? event : null;
            case SETTINGS_CHANGED, SESSION_RENAMED, STATES_CHANGED, HIT_POINTS_CHANGED, STATS_CHANGED, SKILLS_CHANGED,
                 GEAR_CHANGED, SHEET_LAYOUT_CHANGED, PARTICIPANT_JOINED, PARTICIPANT_CONNECTED, PARTICIPANT_AWAY, PARTICIPANT_DISCONNECTED, PARTICIPANT_REMOVED,
                 PARTICIPANT_UPDATED:
                return event;
            // GM-view messages are routed on their own; they must never ride the normal broadcast to players.
            // Sheets go privately to the players they belong to, never on the players topic.
            // An imported map is hidden from the players.
            case GM_VIEW_REQUEST, GM_VIEW, SHEET_CHANGED, MAP_IMPORTED:
                return null;
            // A hidden roll goes privately to the player who rolled it (see BoardEventPublisher.publishRoll).
            case ROLLED:
                return event.roll().hidden() ? null : event;
            default:
                break;
        }
        UUID mapId = event.mapId();
        // Every event about the campaign as a whole is decided above; one that is not (a new kind) is held back from
        // the players rather than looked up as a map, which would fail for every listener.
        if (mapId == null || !fog.isRevealed(mapId)) {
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
                if (context.tokenVisible(token.type(), token.revealed(), token.x(), token.y())) {
                    TokenDto shown = token.redacted(fog.stateTurnsHidden(mapId));
                    return switch (event.type()) {
                        case TOKEN_ADDED -> BoardEvent.tokenAdded(mapId, shown);
                        case TOKEN_UPDATED -> BoardEvent.tokenUpdated(mapId, shown);
                        default -> BoardEvent.tokenMoved(mapId, shown, event.settled());
                    };
                }
                // An NPC dropped outside the field of vision, or hidden again by the GM, disappears for the players.
                // Drag updates are not repeated for hidden tokens to avoid noise.
                boolean gone = event.type() == EventType.TOKEN_UPDATED
                        || (event.type() == EventType.TOKEN_MOVED && event.settled());
                return gone ? BoardEvent.tokenRemoved(mapId, token.id()) : null;
            }
            case OBJECT_ADDED, OBJECT_MOVED, OBJECT_UPDATED: {
                MapObjectDto object = event.object();
                if (fog.context(mapId).objectVisible(object)) {
                    return event;
                }
                // Hidden again, or dropped in unexplored territory: the object disappears for the players.
                boolean gone = event.type() == EventType.OBJECT_UPDATED
                        || (event.type() == EventType.OBJECT_MOVED && event.settled());
                return gone ? BoardEvent.objectRemoved(mapId, object.id()) : null;
            }
            case FLOOR_ADDED, FLOOR_UPDATED: {
                if (fog.context(mapId).floorVisible(event.floor())) {
                    return event;
                }
                // Changed so that it lies in unexplored territory only: it disappears for the players.
                return event.type() == EventType.FLOOR_UPDATED
                        ? BoardEvent.floorRemoved(mapId, event.floor().id()) : null;
            }
            case STROKE_ADDED:
                return fog.context(mapId).strokeVisible(event.stroke().playerDrawn(), event.stroke().points()) ? event : null;
            case STROKE_SPLIT: {
                // Each piece is a drawing of its own: one that lies wholly in unexplored territory is not known.
                FogContext context = fog.context(mapId);
                return BoardEvent.strokeSplit(mapId, event.strokeId(), event.strokes().stream()
                        .filter(s -> context.strokeVisible(s.playerDrawn(), s.points())).toList());
            }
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
            // Ids of things gone, and a ping: nothing hidden in them
            case TOKEN_REMOVED, WALL_REMOVED, NOTE_REMOVED, OBJECT_REMOVED, FLOOR_REMOVED, STROKE_ERASED, STROKES_CLEARED,
                 PLAYER_STROKES_CLEARED, PING:
                return event;
            // Any other kind is held back from the players rather than sent whole. Fog updates never come this way:
            // the players get their own (see BoardEventPublisher.onFogChanged).
            default:
                return null;
        }
    }
}
