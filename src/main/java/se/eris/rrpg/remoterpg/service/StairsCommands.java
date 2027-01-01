package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.ObjectFrame;
import se.eris.rrpg.remoterpg.domain.Stairs;
import se.eris.rrpg.remoterpg.domain.StairsSpot;
import se.eris.rrpg.remoterpg.domain.StairsWay;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallStop;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MakeStairsCommand;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.StairsTakenDto;
import se.eris.rrpg.remoterpg.dto.TakeStairsCommand;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * Stairs: PCs and NPCs that take them to the other end, and the GM joining two places of a map with them. Taking stairs
 * passes the walls between the two ends and explores only what is seen from where the token arrives. Where that is, and
 * that a tag has no match, are never told to a player who has not been shown it; that a wall or a closed door shuts the
 * other end is, when they try.
 */
@Service
@Transactional
public class StairsCommands {

    /** The color of an object that shows nothing (see {@link MapObject#showsNothing()}). */
    private static final String SEE_THROUGH = "#ffffff00";

    /** How many moves stopped by walls taking stairs, or undoing it, counts as: it looks at the walls many times. */
    private static final int MOVES = 4;

    private final BoardAccess access;
    private final TokenRepository tokens;
    private final MapObjectRepository objects;
    private final WallRepository walls;
    private final GameSessionRepository sessions;
    private final FogService fog;
    private final TokenCache tokenCache;
    private final StairsTags tags;
    private final ObjectCommands objectCommands;
    private final MapRoom room;
    /** What was done lately, for the one who did it to take back. */
    private final UndoStash undo;
    private final DragSnapshots drags;
    /** Where the tokens standing on walls came from. */
    private final TokenApproaches approaches;
    /** How often a player may have the walls gone through for a place to arrive. */
    private final WallStopPace pace;

    public StairsCommands(BoardAccess access, TokenRepository tokens, MapObjectRepository objects,
                          WallRepository walls, GameSessionRepository sessions, FogService fog, TokenCache tokenCache,
                          StairsTags tags, ObjectCommands objectCommands, MapRoom room, UndoStash undo,
                          DragSnapshots drags, TokenApproaches approaches, WallStopPace pace) {
        this.access = access;
        this.tokens = tokens;
        this.objects = objects;
        this.walls = walls;
        this.sessions = sessions;
        this.fog = fog;
        this.tokenCache = tokenCache;
        this.tags = tags;
        this.objectCommands = objectCommands;
        this.room = room;
        this.undo = undo;
        this.drags = drags;
        this.approaches = approaches;
        this.pace = pace;
    }

    /**
     * Takes a token up or down the stairs it stands on: the GM any token, a player a PC they may move, by stairs they
     * see. It keeps the way it faces and its height above the ground.
     */
    public BoardEvent take(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TakeStairsCommand cmd) {
        GameMap map = access.mapFor(actor, sessionId, mapId);
        Token token = requireOnMap(tokens, cmd.tokenId(), mapId, "Token");
        requireMayMove(actor, sessionId, token);
        MapObject stairs = requireOnMap(objects, cmd.objectId(), mapId, "Object");
        if (!actor.isGm() && !playersSee(stairs)) {
            throw Errors.notFound("Object not found"); // as one that does not exist
        }
        if (cmd.way() == null) {
            throw Errors.badRequest("Up or down is required");
        }
        StairsTags.End other = tags.otherEnd(stairs, cmd.way());
        if (other == null) {
            Stairs.Way way = stairs.getStairs().way(cmd.way());
            throw Errors.conflict(actor.isGm() && way != null
                    ? "No other stairs on this map have tag " + way.tag() + "."
                    : "These stairs do not go " + word(cmd.way()) + ".");
        }
        MapObject end = other.object();
        BoardPoint from = new BoardPoint(token.getX(), token.getY());
        if (!StairsSpot.standsOn(stairs, from, token.getSize())) {
            throw Errors.conflict(token.getLabel() + " is no longer on the stairs.");
        }
        pace.require(actor.participantId(), MOVES);
        List<Wall> onMap = walls.findByMapIdOrderByCreatedAt(mapId);
        if (!actor.isGm() && map.isWallsStopTokens() && !StairsSpot.isWithinReach(stairs, cmd.way(), from,
                StairsSpot.Walls.of(onMap, stairs), approaches.cameFrom(token.getId(), from))) {
            throw Errors.conflict("There is a wall between " + token.getLabel() + " and the stairs.");
        }
        StairsSpot.Walls roundEnd = StairsSpot.Walls.of(onMap, end);
        if (!actor.isGm() && map.isWallsStopTokens() && StairsSpot.isShut(end, other.way(), roundEnd)) {
            throw Errors.conflict("The stairs are closed at the other end.");
        }
        undo.requireUnused(cmd.undoId()); // before the token is put down: the side it came from is not rolled back
        BoardPoint to = StairsSpot.arrival(end, other.way(), map.getGridShape(), snapOf(map), token.getSize(),
                roundEnd, standing(map, token),
                p -> new BoardPoint(onBoard(p.x()), onBoard(p.y())));
        boolean knew = fog.playersKnow(map, token);
        put(actor, map, token, to);
        undo.keepStairsTaken(cmd.undoId(), actor, sessionId, mapId,
                new UndoStash.StairsTaken(token.getId(), stairs.getId(), ObjectFrame.of(stairs), cmd.way(),
                        end.getId(), ObjectFrame.of(end), end.isRevealed(), from, to));
        return BoardEvent.stairsTaken(mapId, tokenCache.dto(token), new StairsTakenDto(cmd.way(),
                actor.participantId(), playersSee(end) ? null : end.getId()), knew);
    }

    /**
     * Puts a token that took stairs back where it stood before, past any walls. Refused when it has moved since, when
     * the actor may no longer move it, and for a player when the GM has closed the stairs meanwhile (hidden or moved
     * them, parted their ends, or put a wall before them): they would go back by a way that is no longer there.
     */
    BoardEvent putBack(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UndoStash.StairsTaken taken) {
        GameMap map = access.mapFor(actor, sessionId, mapId);
        Token token = requireOnMap(tokens, taken.tokenId(), mapId, "Token");
        requireMayMove(actor, sessionId, token);
        if (!new BoardPoint(token.getX(), token.getY()).equals(taken.to())) {
            throw Errors.conflict(token.getLabel() + " has moved since, so it stays where it is.");
        }
        pace.require(actor.participantId(), MOVES);
        if (!actor.isGm() && !areStillOpen(taken, map)) {
            throw Errors.conflict("Those stairs are closed now, so " + token.getLabel() + " stays where it is.");
        }
        boolean knew = fog.playersKnow(map, token);
        put(actor, map, token, taken.from());
        return BoardEvent.tokenPutDown(mapId, tokenCache.dto(token), knew);
    }

    /**
     * Whether the players still see the stairs a token took, the other end is not hidden if it was shown then, both
     * ends are where they were and still lead to each other, and where walls stop the players' tokens none has come
     * between the token and either end, or over where it stood.
     */
    private boolean areStillOpen(UndoStash.StairsTaken taken, GameMap map) {
        List<Wall> onMap = map.isWallsStopTokens() ? walls.findByMapIdOrderByCreatedAt(map.getId()) : List.of();
        if (WallStop.onAny(WallStop.stopping(onMap), taken.from())) {
            return false;
        }
        return objects.findByIdAndMapId(taken.stairsId(), map.getId())
                .filter(stairs -> playersSee(stairs) && ObjectFrame.of(stairs).equals(taken.stairsAt()))
                .filter(stairs -> StairsSpot.isWithinReach(stairs, taken.way(), taken.from(),
                        StairsSpot.Walls.of(onMap, stairs), null))
                .map(stairs -> tags.otherEnd(stairs, taken.way()))
                .filter(end -> end.object().getId().equals(taken.endId())
                        && ObjectFrame.of(end.object()).equals(taken.endAt())
                        && (!taken.endRevealed() || end.object().isRevealed())
                        && StairsSpot.isWithinReach(end.object(), end.way(), taken.to(),
                                StairsSpot.Walls.of(onMap, end.object()), null)).isPresent();
    }

    /** Stores the token at its new spot; what the PCs see is worked out from there, and nothing on the way. */
    private void put(ParticipantPrincipal actor, GameMap map, Token token, BoardPoint at) {
        token.setX(at.x());
        token.setY(at.y());
        tokens.save(token);
        approaches.moved(token.getId(), map.getId(), at, at,
                walls.findByMapIdOrderByCreatedAt(map.getId()).stream().flatMap(w -> w.segments().stream()).toList());
        drags.forget(actor, token.getId());
        if (token.affectsVision()) {
            fog.autoRecalculate(map.getId());
        }
    }

    private void requireMayMove(ParticipantPrincipal actor, UUID sessionId, Token token) {
        access.requireNotFrozen(actor, sessionId);
        if (!actor.isGm() && !access.mayPlace(actor, sessionId, token)) {
            throw Errors.forbidden("You can only move your own PC token");
        }
    }

    /** The other tokens of the map that the players know of, the only ones that keep a spot from being arrived at. */
    private @NonNull List<StairsSpot.Standing> standing(GameMap map, Token arriving) {
        return tokens.findByMapIdOrderByCreatedAt(map.getId()).stream()
                .filter(t -> !t.getId().equals(arriving.getId()) && fog.playersKnowOnceShown(map, t))
                .map(t -> new StairsSpot.Standing(t.getX(), t.getY(), t.getSize())).toList();
    }

    private boolean playersSee(MapObject object) {
        return fog.context(object.getMapId()).objectVisible(MapObjectDto.from(object));
    }

    /** Where tokens may be put down on the map, as for a drag ({@link TokenCommands}). */
    private TokenSnap snapOf(GameMap map) {
        return map.getTokenSnap() != null ? map.getTokenSnap() : sessions.findById(map.getSessionId())
                .map(GameSession::getRules).map(CampaignRules::tokenSnap).orElse(TokenSnap.FREE);
    }

    private static @NonNull String word(StairsWay way) {
        return way == StairsWay.UP ? "up" : "down";
    }

    /**
     * GM only: joins two places of the map, the foot going up and the top going down, with a tag nothing on the map
     * has. An end that is no object yet becomes one that shows nothing, hidden from the players as any new object and
     * locked, so that it is not dragged by mistake.
     */
    public List<BoardEvent> make(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MakeStairsCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        Stairs up = StairsTags.checked(new Stairs(new Stairs.Way(cmd.tag()), null));
        if (up.up() == null) {
            throw Errors.badRequest("A tag is required");
        }
        if (cmd.foot() == null || cmd.top() == null || cmd.foot().objectId() == null
                || cmd.top().objectId() == null) {
            throw Errors.badRequest("The foot and the top of the stairs are required");
        }
        if (cmd.foot().objectId().equals(cmd.top().objectId())) {
            throw Errors.badRequest("The foot and the top of the stairs are the same place");
        }
        List<MapObject> taken = tags.withTag(mapId, null, up.up().tag());
        if (!taken.isEmpty()) {
            throw Errors.conflict("Tag " + up.up().tag() + " is on " + taken.getFirst().getName() + " already");
        }
        List<BoardEvent> events = new ArrayList<>();
        List<UndoStash.StairsMade> made = new ArrayList<>();
        joinEnd(sessionId, mapId, cmd.foot(), StairsWay.UP, up.up(), events, made);
        joinEnd(sessionId, mapId, cmd.top(), StairsWay.DOWN, up.up(), events, made);
        undo.keepStairsMade(cmd.undoId(), actor, sessionId, mapId, made);
        return events;
    }

    private void joinEnd(UUID sessionId, UUID mapId, MakeStairsCommand.End end, StairsWay goes, Stairs.Way way,
                         List<BoardEvent> events, List<UndoStash.StairsMade> made) {
        boolean isNew = end.x() != null || end.y() != null;
        MapObject object;
        if (isNew) {
            if (end.x() == null || end.y() == null) {
                throw Errors.badRequest("Both x and y, or neither");
            }
            requireCoordinate(end.x());
            requireCoordinate(end.y());
            requireNewId(objects, undo, end.objectId(), "Object already exists");
            room.requireObjectRoom(mapId, 1);
            object = new MapObject(sessionId, mapId, "Stairs", null, round(end.x()), round(end.y()), 1, 1,
                    objects.maxStackOrder(mapId) + 1);
            object.setId(end.objectId());
            object.setColor(SEE_THROUGH);
            object.setLocked(true);
        } else {
            object = requireOnMap(objects, end.objectId(), mapId, "Object");
            Stairs.Way already = object.getStairs().way(goes);
            if (already != null) {
                throw Errors.conflict(object.getName() + " already goes " + word(goes) + ", with tag "
                        + already.tag() + ".");
            }
        }
        boolean knew = !isNew && playersSee(object);
        object.setStairs(object.getStairs().with(goes, way));
        MapObjectDto dto = MapObjectDto.from(objects.save(object));
        events.add(isNew ? BoardEvent.objectAdded(mapId, dto) : BoardEvent.objectUpdated(mapId, dto, knew));
        made.add(new UndoStash.StairsMade(object.getId(), goes, way.tag(), isNew));
    }

    /**
     * Takes away stairs the GM made: the objects made for them, unless they have become an end of other stairs too, and
     * the tag of the others. What is gone or changed since is left as it is.
     */
    List<BoardEvent> takeAway(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                              List<UndoStash.StairsMade> made) {
        access.gmMap(actor, sessionId, mapId);
        List<BoardEvent> events = new ArrayList<>();
        for (UndoStash.StairsMade end : made) {
            MapObject object = objects.findByIdAndMapId(end.objectId(), mapId).orElse(null);
            Stairs.Way way = object == null ? null : object.getStairs().way(end.goes());
            if (way == null || !Stairs.key(way.tag()).equals(Stairs.key(end.tag()))) {
                continue;
            }
            Stairs left = object.getStairs().with(end.goes(), null);
            if (end.isNew() && left.goNowhere()) {
                events.addAll(objectCommands.removeObject(actor, sessionId, mapId,
                        new RemoveObjectCommand(object.getId(), null)));
                continue;
            }
            boolean knew = playersSee(object);
            Stairs before = object.getStairs();
            object.setStairs(left);
            events.add(BoardEvent.objectUpdated(mapId, MapObjectDto.from(objects.save(object)), knew));
            events.addAll(tags.othersChanged(mapId, object.getId(), before, left));
        }
        return events;
    }
}
