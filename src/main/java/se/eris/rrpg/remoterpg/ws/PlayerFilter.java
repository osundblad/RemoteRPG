package se.eris.rrpg.remoterpg.ws;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.LightOutDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.StateEndedDto;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.service.FogService;

import java.util.List;
import java.util.UUID;
import java.util.function.BiFunction;

/**
 * Decides what part of a board event the players may receive. Hidden things never leave the server: nothing
 * on a map the GM has not revealed, and with fog of war on, NPC tokens outside the field of vision and drawings
 * and floors in unexplored areas are simply not sent; neither are walls and doors there. Secret doors the players have
 * not found yet are sent to them disguised as plain walls. Where the GM keeps them to themselves, the turns left on the
 * tokens' states are left out. Of a fight they get the order of what they know, without the NPCs' values when those are
 * the GM's.
 */
@Component
public class PlayerFilter {

    private final FogService fog;

    public PlayerFilter(FogService fog) {
        this.fog = fog;
    }

    /**
     * The event to send to the players, or null if they should not get it. Every type of event is decided here, so a
     * new one does not compile until it is decided what the players get of it.
     */
    public BoardEvent forPlayers(BoardEvent event) {
        if (event.gmOnly()) {
            return null;
        }
        return switch (event.type()) {
            // Players only know about revealed maps: of a hidden one they hear nothing, not even that it changed. A map
            // they knew that got hidden or deleted disappears from their tabs.
            case MAP_ADDED -> event.map().revealed() ? withMapForPlayers(event) : null;
            case MAP_UPDATED -> event.map().revealed() ? withMapForPlayers(event)
                    : event.playersKnew() ? BoardEvent.mapRemoved(event.mapId(), true) : null;
            case MAP_REMOVED -> event.playersKnew() ? event : null;
            // Likewise clocks: only shown ones, and one hidden or deleted that they knew disappears.
            case CLOCK_UPDATED -> event.clock().shown() ? event
                    : event.playersKnew() ? BoardEvent.clockRemoved(event.clock().id(), true) : null;
            case CLOCK_REMOVED -> event.playersKnew() ? event : null;
            // Lights that burnt out: the PCs' on maps the players know; an NPC's is the GM's business.
            case LIGHTS_OUT -> {
                List<LightOutDto> shown = event.lightsOut() == null ? List.of() : event.lightsOut().stream()
                        .filter(l -> l.type() == TokenType.PC && fog.isRevealed(l.mapId())).toList();
                yield shown.isEmpty() ? null : BoardEvent.lightsOut(shown);
            }
            // The in-game time without what it is now, while the players may not see it
            case SETTINGS_CHANGED -> event.settings() == null ? event
                    : BoardEvent.settingsChanged(event.settings().forPlayers());
            case SESSION_RENAMED, STATES_CHANGED, HIT_POINTS_CHANGED, STATS_CHANGED, RESOURCES_CHANGED,
                 SKILLS_CHANGED,
                 GEAR_CHANGED, SHEET_LAYOUT_CHANGED, PARTICIPANT_JOINED, PARTICIPANT_CONNECTED,
                 PARTICIPANT_DISCONNECTED, PARTICIPANT_REMOVED, PARTICIPANT_UPDATED, SCHEDULE_CHANGED,
                 LOGS_CHANGED, SIGNALS_CHANGED, SAFETY_CARD, SAFETY_CARD_DONE -> event;
            // GM-view messages are routed on their own; they must never ride the normal broadcast to players.
            // Sheets go privately to the players they belong to, never on the players topic.
            // An imported map is hidden from the players.
            // Fog and lights come with an event of their own for the players (see BoardEventPublisher.onFogChanged).
            // Handouts go privately to the players they are for (see BoardEvent.privately).
            // The campaign's Discord channel is the GM's business, and so is whether the game is saved, and who left
            // rather than was removed. Whom the campaign is offered to, only the two know (see BoardEvent.privately).
            case GM_VIEW_REQUEST, GM_VIEW, SHEET_CHANGED, MAP_IMPORTED, FOG_UPDATED, GLOWS_UPDATED, HANDOUT_UPDATED,
                 HANDOUT_OPENED, HANDOUT_REMOVED, DISCORD_CHANGED, SAVING_CHANGED, PARTICIPANT_LEFT,
                 OWNER_OFFER -> null;
            // A hidden roll goes privately to the player who rolled it (see BoardEventPublisher.publishRoll).
            case ROLLED -> event.roll().hidden() ? null : event;
            case WALL_ADDED, WALL_UPDATED -> onRevealedMap(event, this::wall);
            case TOKEN_ADDED, TOKEN_MOVED, TOKEN_UPDATED -> onRevealedMap(event, this::token);
            case OBJECT_ADDED, OBJECT_MOVED, OBJECT_UPDATED -> onRevealedMap(event, this::object);
            case FLOOR_ADDED, FLOOR_UPDATED -> onRevealedMap(event, this::floor);
            case STROKE_ADDED -> onRevealedMap(event, (_, mapId) -> fog.context(mapId)
                    .strokeVisible(event.stroke().playerDrawn(), event.stroke().points()) ? event : null);
            // A drawing moved where the fog hides it is gone for the players; one moved into sight comes; of one they
            // could see neither before nor after they hear nothing.
            case STROKE_UPDATED -> onRevealedMap(event, (_, mapId) -> fog.context(mapId)
                    .strokeVisible(event.stroke().playerDrawn(), event.stroke().points())
                    ? event : event.playersKnew() ? BoardEvent.strokeErased(mapId, event.stroke().id()) : null);
            case STROKE_SPLIT -> onRevealedMap(event, (_, mapId) -> {
                // Each piece is a drawing of its own: one that lies wholly in unexplored territory is not known.
                FogContext context = fog.context(mapId);
                List<StrokeDto> left = event.strokes().stream()
                        .filter(s -> context.strokeVisible(s.playerDrawn(), s.points())).toList();
                return event.playersKnew() || !left.isEmpty()
                        ? BoardEvent.strokeSplit(mapId, event.strokeId(), left, event.playersKnew()) : null;
            });
            // A hidden note does not exist for players; a revealed one arrives without its GM section.
            case NOTE_ADDED -> onRevealedMap(event, (_, mapId) ->
                    event.note().revealed() ? BoardEvent.noteAdded(mapId, event.note().redacted()) : null);
            case NOTE_MOVED -> onRevealedMap(event, (_, mapId) -> event.note().revealed()
                    ? BoardEvent.noteMoved(mapId, event.note().redacted(), event.settled()) : null);
            // Unrevealing a note makes it disappear for players, just like hiding a map; a change of one that was
            // hidden already is none of theirs.
            case NOTE_UPDATED -> onRevealedMap(event, (_, mapId) -> event.note().revealed()
                    ? BoardEvent.noteUpdated(mapId, event.note().redacted())
                    : event.playersKnew() ? BoardEvent.noteRemoved(mapId, event.note().id()) : null);
            // A fight without what the players may not know: NPCs hidden or out of sight, hidden entries, and the NPCs'
            // values when they are the GM's (see CombatDto.forPlayers).
            case COMBAT_UPDATED -> onRevealedMap(event, (_, mapId) -> event.combat() == null ? event
                    : BoardEvent.combatUpdated(mapId, event.combat().forPlayers(fog.context(mapId))));
            // The lines of a fight's log that are not the GM's alone
            case COMBAT_LOGGED -> onRevealedMap(event, (_, mapId) -> {
                List<CombatLogLine> shown = event.combatLog().stream().filter(l -> !l.gmOnly()).toList();
                return shown.isEmpty() ? null : BoardEvent.combatLogged(mapId, shown);
            });
            // States that ran out, of tokens the players see, unless the turns left are the GM's
            case STATES_ENDED -> onRevealedMap(event, (_, mapId) -> {
                if (fog.stateTurnsHidden(mapId)) {
                    return null;
                }
                FogContext known = fog.context(mapId);
                List<StateEndedDto> shown = event.statesEnded().stream()
                        .filter(s -> known.tokenVisible(s.type(), s.revealed(), s.x(), s.y(), s.size())).toList();
                return shown.isEmpty() ? null : BoardEvent.statesEnded(mapId, shown);
            });
            // A token deleted that they never saw is none of theirs.
            case TOKEN_REMOVED -> onRevealedMap(event, (_, mapId) -> event.playersKnew()
                    ? BoardEvent.tokenRemoved(mapId, event.tokenId()) : null);
            // Likewise anything else deleted
            case WALL_REMOVED, NOTE_REMOVED, OBJECT_REMOVED, FLOOR_REMOVED, STROKE_ERASED ->
                    onRevealedMap(event, (_, _) -> event.playersKnew() ? event : null);
            case STROKES_CLEARED -> onRevealedMap(event, (_, _) -> event.playersKnew() ? event : null);
            // The players' own drawings gone, which they always see, and a ping: nothing hidden in them
            case PLAYER_STROKES_CLEARED, PING -> onRevealedMap(event, (_, _) -> event);
            // Of a travel map only what they have explored: worked out as it changed (see TravelKnowledge)
            case TRAVEL_CHANGED -> onRevealedMap(event, (_, mapId) -> event.playersTravelChange() == null ? null
                    : BoardEvent.travelChanged(mapId, event.playersTravelChange(), event.playersTravelChange()));
            case MEASURED -> onRevealedMap(event, (_, _) -> event.measure().shown() ? event : null);
            case TEMPLATE_PLACED -> onRevealedMap(event, (_, _) -> event.template().shown() ? event : null);
        };
    }

    private static BoardEvent withMapForPlayers(BoardEvent event) {
        return event.toBuilder().map(event.map().forPlayers()).travel(null).build();
    }

    /** What the players get of an event on a map: nothing on a map they do not know, else what {@code shown} gives. */
    private @Nullable BoardEvent onRevealedMap(BoardEvent event, BiFunction<BoardEvent, UUID, BoardEvent> shown) {
        UUID mapId = event.mapId();
        return mapId != null && fog.isRevealed(mapId) ? shown.apply(event, mapId) : null;
    }

    /**
     * Walls and doors in explored areas are known to the players (also when opened, closed or revealed); those
     * elsewhere arrive with the fog update that explores them. Secret doors the players have not found yet reach them
     * as plain walls. A wall they knew that they know nothing of after the change (a found secret door hidden again
     * before they looked at it as a wall, say: {@code playersKnew}) is gone for them; of a wall they never knew they hear
     * nothing, not even that it changed.
     */
    private @Nullable BoardEvent wall(BoardEvent event, UUID mapId) {
        WallDto wall = fog.playerView(mapId, event.wall());
        if (wall == null) {
            return event.playersKnew() ? BoardEvent.wallRemoved(mapId, event.wall().id()) : null;
        }
        return event.type() == EventType.WALL_ADDED
                ? BoardEvent.wallAdded(mapId, wall)
                : BoardEvent.wallUpdated(mapId, wall);
    }

    /**
     * A token the players can see, without what the GM keeps from them; an NPC dropped outside the field of vision, or
     * hidden again by the GM, disappears for them. Drag updates are not repeated for hidden tokens, to avoid noise, and
     * of a move or a change of one they could not see before either ({@code playersKnew}) they hear nothing.
     */
    private @Nullable BoardEvent token(BoardEvent event, UUID mapId) {
        TokenDto token = event.token();
        if (fog.context(mapId).tokenVisible(token.type(), token.revealed(), token.x(), token.y(), token.size())) {
            TokenDto shown = fog.playerView(mapId, token);
            return switch (event.type()) {
                case TOKEN_ADDED -> BoardEvent.tokenAdded(mapId, shown);
                case TOKEN_UPDATED -> BoardEvent.tokenUpdated(mapId, shown);
                default -> {
                    BoardEvent moved = BoardEvent.tokenMoved(mapId, shown, event.settled(), event.waypoints());
                    // A PC that took stairs; of an NPC the GM took they see only that it is somewhere else
                    yield event.stairs() == null || token.type() != TokenType.PC ? moved
                            : moved.toBuilder().stairs(event.stairs().forPlayers()).build();
                }
            };
        }
        return event.playersKnew() && gone(event, EventType.TOKEN_UPDATED, EventType.TOKEN_MOVED)
                ? BoardEvent.tokenRemoved(mapId, token.id()) : null;
    }

    /**
     * An object the players can see, without the tags of stairs; hidden again, or dropped in unexplored territory, it disappears for them, if they
     * knew it.
     */
    private @Nullable BoardEvent object(BoardEvent event, UUID mapId) {
        MapObjectDto object = event.object();
        if (fog.context(mapId).objectVisible(object)) {
            return event.toBuilder().object(fog.playerView(mapId, object)).takenTags(null).build();
        }
        return event.playersKnew() && gone(event, EventType.OBJECT_UPDATED, EventType.OBJECT_MOVED)
                ? BoardEvent.objectRemoved(mapId, object.id()) : null;
    }

    /**
     * A floor the players can see; one they knew, changed so that it lies in unexplored territory only, disappears for
     * them.
     */
    private @Nullable BoardEvent floor(BoardEvent event, UUID mapId) {
        if (fog.context(mapId).floorVisible(event.floor())) {
            return event;
        }
        return event.playersKnew() && event.type() == EventType.FLOOR_UPDATED
                ? BoardEvent.floorRemoved(mapId, event.floor().id()) : null;
    }

    /** Whether what the players can no longer see is gone for them: changed, or settled where they cannot see it. */
    private static boolean gone(BoardEvent event, EventType updated, EventType moved) {
        return event.type() == updated || (event.type() == moved && event.settled());
    }
}
