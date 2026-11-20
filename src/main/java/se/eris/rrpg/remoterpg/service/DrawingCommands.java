package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.PingCommand;
import se.eris.rrpg.remoterpg.dto.PingDto;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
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
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;

    public DrawingCommands(BoardAccess access, StrokeRepository strokes, UndoStash undo) {
        this.access = access;
        this.strokes = strokes;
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
        String serialized = points.stream().map(d -> Double.toString(round(d))).collect(Collectors.joining(","));
        Stroke draft = new Stroke(sessionId, mapId, cmd.color(), cmd.width(), serialized, playerDrawn);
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
