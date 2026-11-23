package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EraseAlongCommand;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.PingCommand;
import se.eris.rrpg.remoterpg.dto.PingDto;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * Drawing on a map, and pinging a spot on it; neither is part of the fog of war.
 */
@Service
@Transactional
public class DrawingCommands {

    private final BoardAccess access;
    private final StrokeRepository strokes;
    private final StrokeCache strokeCache;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;

    public DrawingCommands(BoardAccess access, StrokeRepository strokes, StrokeCache strokeCache, UndoStash undo) {
        this.access = access;
        this.strokes = strokes;
        this.strokeCache = strokeCache;
        this.undo = undo;
    }

    /**
     * The GM can always draw; players only when the GM allows it. What a player draws is marked as theirs so it
     * can be cleared separately.
     */
    public BoardEvent addStroke(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddStrokeCommand cmd) {
        access.requireMayDraw(actor, sessionId, mapId);
        requireColor(cmd.color());
        if (!Double.isFinite(cmd.width()) || cmd.width() < 0.5 || cmd.width() > MAX_STROKE_WIDTH) {
            throw Errors.badRequest("Stroke width must be from 0.5 to " + (int) MAX_STROKE_WIDTH);
        }
        List<Double> points = cmd.points();
        if (points == null || points.size() < 2 || points.size() % 2 != 0 || points.size() > MAX_STROKE_VALUES
                || points.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("Invalid stroke points");
        }
        points.forEach(BoardValidation::requireCoordinate);
        if (strokes.countByMapId(mapId) >= MAX_STROKES_PER_MAP) {
            throw Errors.badRequest("Too many strokes; clear the drawing first");
        }
        boolean playerDrawn = !actor.isGm() || cmd.drawnAsPlayer();
        if (playerDrawn && strokes.countByMapIdAndPlayerDrawnTrue(mapId) >= MAX_PLAYER_STROKES_PER_MAP) {
            throw Errors.badRequest("Too many player drawings; clear them first");
        }
        Stroke draft = new Stroke(sessionId, mapId, cmd.color(), cmd.width(), serialized(points), playerDrawn);
        if (cmd.id() != null) {
            if (strokes.existsById(cmd.id())) {
                throw Errors.badRequest("A drawing with that id exists");
            }
            draft.setId(cmd.id());
        }
        draft.setAuthorParticipantId(actor.participantId());
        Stroke stroke = strokes.save(draft);
        return BoardEvent.strokeAdded(mapId, StrokeDto.from(stroke));
    }

    /**
     * The GM erases any drawing. Players, when they may draw, erase drawings made by players (any player's), never
     * the GM's.
     */
    public BoardEvent eraseStroke(ParticipantPrincipal actor, UUID sessionId, UUID mapId, EraseStrokeCommand cmd) {
        access.requireMayDraw(actor, sessionId, mapId);
        if (cmd.strokeId() == null) {
            throw Errors.badRequest("Stroke id is required");
        }
        Stroke stroke = strokes.findById(cmd.strokeId()).filter(s -> s.getMapId().equals(mapId))
                .orElseThrow(() -> Errors.notFound("Stroke not found"));
        if (!actor.isGm() && !stroke.isPlayerDrawn()) {
            throw Errors.forbidden("Players can only erase drawings made by players");
        }
        strokes.delete(stroke);
        undo.keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.strokes.add(stroke));
        return BoardEvent.strokeErased(mapId, cmd.strokeId());
    }

    /**
     * Erases the parts of drawings that a sweep of the eraser touched: what is left of each stays as drawings of their
     * own, in its place in the stack and by whoever drew it. The same drawings may be erased as with
     * {@link #eraseStroke}; others the sweep passes over are left alone. One event for each drawing touched.
     */
    public List<BoardEvent> eraseAlong(ParticipantPrincipal actor, UUID sessionId, UUID mapId, EraseAlongCommand cmd) {
        access.requireMayDraw(actor, sessionId, mapId);
        List<Double> sweep = cmd.path();
        if (sweep == null || sweep.size() < 2 || sweep.size() % 2 != 0 || sweep.size() > 2 * MAX_ERASE_POINTS
                || sweep.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("Invalid eraser path");
        }
        sweep.forEach(BoardValidation::requireCoordinate);
        if (!Double.isFinite(cmd.radius()) || cmd.radius() <= 0 || cmd.radius() > MAX_ERASE_RADIUS) {
            throw Errors.badRequest("Eraser radius must be above 0 and at most " + (int) MAX_ERASE_RADIUS);
        }
        double[] path = sweep.stream().mapToDouble(Double::doubleValue).toArray();
        boolean onlyPlayers = !actor.isGm() || cmd.erasedAsPlayer();
        Map<UUID, List<double[]>> left = new LinkedHashMap<>();
        long more = 0;
        long morePlayers = 0;
        for (StrokeDto stroke : strokeCache.onMap(sessionId, mapId)) {
            if (onlyPlayers && !stroke.playerDrawn()) {
                continue;
            }
            // The ends left are round: cut half the line's width beyond the eraser, they reach no further than it.
            List<double[]> pieces = StrokePieces.outside(stroke.points(), path, cmd.radius() + stroke.width() / 2);
            if (pieces != null) {
                left.put(stroke.id(), pieces);
                more += pieces.size() - 1;
                morePlayers += stroke.playerDrawn() ? pieces.size() - 1 : 0;
            }
        }
        if (more > 0 && strokes.countByMapId(mapId) + more > MAX_STROKES_PER_MAP
                || morePlayers > 0
                && strokes.countByMapIdAndPlayerDrawnTrue(mapId) + morePlayers > MAX_PLAYER_STROKES_PER_MAP) {
            throw Errors.badRequest("Erasing that would leave too many pieces; erase whole drawings instead");
        }
        UndoStash.Deleted undoable = undo.entry(cmd.undoId(), sessionId, mapId, actor.participantId());
        List<BoardEvent> events = new ArrayList<>();
        left.forEach((id, pieces) -> events.add(replace(strokes.findById(id).orElseThrow(), pieces, undoable)));
        return events;
    }

    /** Puts the pieces left of a drawing in its place. */
    private BoardEvent replace(Stroke stroke, List<double[]> pieces, UndoStash.Deleted undoable) {
        strokes.delete(stroke);
        List<StrokeDto> rest = new ArrayList<>();
        List<UUID> added = new ArrayList<>();
        for (double[] points : pieces) {
            Stroke piece = new Stroke(stroke.getSessionId(), stroke.getMapId(), stroke.getColor(), stroke.getWidth(),
                    serialized(Arrays.stream(points).boxed().toList()), stroke.isPlayerDrawn());
            piece.setAuthorParticipantId(stroke.getAuthorParticipantId());
            piece.setCreatedAt(stroke.getCreatedAt());
            strokes.save(piece);
            added.add(piece.getId());
            rest.add(StrokeDto.from(piece));
        }
        if (undoable != null) {
            undoable.strokes.add(stroke);
            undoable.addedStrokes.addAll(added);
        }
        return BoardEvent.strokeSplit(stroke.getMapId(), stroke.getId(), rest);
    }

    /** Points as they are stored. */
    private static String serialized(List<Double> points) {
        return points.stream().map(d -> Double.toString(round(d))).collect(Collectors.joining(","));
    }

    /** GM only: removes every drawing, the GM's and the players'. */
    public BoardEvent clearStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        return clearStrokes(actor, sessionId, mapId, null);
    }

    /** As {@link #clearStrokes(ParticipantPrincipal, UUID, UUID)}, keeping the drawings under {@code undoId}. */
    public BoardEvent clearStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID undoId) {
        access.gmMap(actor, sessionId, mapId);
        List<Stroke> all = strokes.findByMapIdOrderByCreatedAt(mapId);
        strokes.deleteAll(all);
        undo.keep(undoId, actor, sessionId, mapId, kept -> kept.strokes.addAll(all));
        return BoardEvent.strokesCleared(mapId);
    }

    /** The GM, and players when they may draw: removes all drawings made by players, and nothing else. */
    public BoardEvent clearPlayerStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        return clearPlayerStrokes(actor, sessionId, mapId, null);
    }

    /** As {@link #clearPlayerStrokes(ParticipantPrincipal, UUID, UUID)}, keeping the drawings under {@code undoId}. */
    public BoardEvent clearPlayerStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID undoId) {
        access.requireMayDraw(actor, sessionId, mapId);
        List<Stroke> players = strokes.findByMapIdOrderByCreatedAt(mapId).stream()
                .filter(Stroke::isPlayerDrawn)
                .toList();
        strokes.deleteAll(players);
        undo.keep(undoId, actor, sessionId, mapId, kept -> kept.strokes.addAll(players));
        return BoardEvent.playerStrokesCleared(mapId);
    }

    /** Anybody who may draw: removes the drawings they made themselves on the map, one erase event each. */
    public List<BoardEvent> clearMyStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        return clearMyStrokes(actor, sessionId, mapId, null);
    }

    /** As {@link #clearMyStrokes(ParticipantPrincipal, UUID, UUID)}, keeping the drawings under {@code undoId}. */
    public List<BoardEvent> clearMyStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID undoId) {
        access.requireMayDraw(actor, sessionId, mapId);
        List<Stroke> mine = strokes.findByMapIdAndAuthorParticipantId(mapId, actor.participantId());
        strokes.deleteAll(mine);
        undo.keep(undoId, actor, sessionId, mapId, kept -> kept.strokes.addAll(mine));
        return mine.stream().map(s -> BoardEvent.strokeErased(mapId, s.getId())).toList();
    }

    /**
     * Anyone points at a spot on a map they can see. Only the GM can also pull everybody's view there; a player
     * asking for it just pings.
     */
    @Transactional(readOnly = true)
    public BoardEvent ping(ParticipantPrincipal actor, UUID sessionId, UUID mapId, PingCommand cmd) {
        access.mapFor(actor, sessionId, mapId);
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        return BoardEvent.ping(mapId, new PingDto(actor.participantId(), round(cmd.x()), round(cmd.y()),
                actor.isGm() && cmd.pulls()));
    }
}
