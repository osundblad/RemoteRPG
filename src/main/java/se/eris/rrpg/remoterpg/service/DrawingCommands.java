package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dto.MeasureDto;
import se.eris.rrpg.remoterpg.dto.MeasureCommand;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EraseAlongCommand;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.MoveStrokesCommand;
import se.eris.rrpg.remoterpg.dto.PingCommand;
import se.eris.rrpg.remoterpg.dto.PingDto;
import se.eris.rrpg.remoterpg.dto.PlaceStrokesCommand;
import se.eris.rrpg.remoterpg.dto.Points;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.StyleStrokesCommand;
import se.eris.rrpg.remoterpg.dto.TemplateClearCommand;
import se.eris.rrpg.remoterpg.dto.TemplateCommand;
import se.eris.rrpg.remoterpg.dto.TemplateDto;
import se.eris.rrpg.remoterpg.dto.TemplateShape;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * Drawing on a map, pinging a spot on it and measuring with the ruler; none is part of the fog of war.
 */
@Service
@Transactional
public class DrawingCommands {

    /** The most squares an area template reaches (its radius, length or side), as the browsers allow. */
    static final int MAX_TEMPLATE_SQUARES = 100;
    /** The fewest squares an area template reaches, placed freely with Alt. */
    static final double MIN_TEMPLATE_SQUARES = 0.1;
    /**
     * The longest line of fire, in squares: across the largest map from corner to corner, however diagonals count
     * (200 squares a side, the diagonal 300 when every other diagonal step counts 2). It may be as short as nothing.
     */
    static final int MAX_LINE_OF_FIRE_SQUARES = 300;
    /** The widest footprint an area template starts from, in squares across: a token of size 4. */
    static final int MAX_TEMPLATE_ORIGIN = 4;

    private final BoardAccess access;
    private final StrokeRepository strokes;
    private final StrokeCache strokeCache;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;
    private final MapRoom room;
    /** What the players see of the drawings. */
    private final FogService fog;

    public DrawingCommands(BoardAccess access, StrokeRepository strokes, StrokeCache strokeCache, UndoStash undo,
                           MapRoom room, FogService fog) {
        this.fog = fog;
        this.access = access;
        this.room = room;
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
        requireStrokeWidth(cmd.width());
        List<Double> points = cmd.points();
        PointValues.requireStroke(points);
        boolean playerDrawn = !actor.isGm() || cmd.drawnAsPlayer();
        room.askedBy(actor).requireStrokeRoom(mapId, 1, playerDrawn ? 1 : 0);
        Stroke draft = new Stroke(sessionId, mapId, cmd.color(), cmd.width(), PointValues.stored(points), playerDrawn);
        requireNewId(strokes, undo, cmd.id(), "A drawing with that id exists");
        if (cmd.id() != null) {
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
        return BoardEvent.strokeErased(mapId, stroke.getId(), playersSee(stroke));
    }

    /**
     * Changes how drawings already made look (their color and width, each left as it is when not given), all of them
     * or none, with the rights of {@link #eraseStroke}. One event per drawing.
     */
    public List<BoardEvent> styleStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                         StyleStrokesCommand cmd) {
        access.requireMayDraw(actor, sessionId, mapId);
        if (cmd.color() != null) {
            requireColor(cmd.color());
        }
        if (cmd.width() != null) {
            requireStrokeWidth(cmd.width());
        }
        List<Stroke> styled = listedStrokes(actor, mapId, cmd.strokeIds());
        List<BoardEvent> events = new ArrayList<>();
        for (Stroke stroke : styled) {
            boolean playersKnew = playersSee(stroke);
            if (cmd.color() != null) {
                stroke.setColor(cmd.color());
            }
            if (cmd.width() != null) {
                stroke.setWidth(cmd.width());
            }
            events.add(BoardEvent.strokeUpdated(mapId, StrokeDto.from(strokes.save(stroke)), playersKnew));
        }
        return events;
    }

    /**
     * Moves drawings already made together, by the same distance, all of them or none (one moved off the board is
     * refused), with the rights of {@link #eraseStroke}. One event per drawing.
     */
    public List<BoardEvent> moveStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                        MoveStrokesCommand cmd) {
        access.requireMayDraw(actor, sessionId, mapId);
        List<Stroke> moved = listedStrokes(actor, mapId, cmd.strokeIds());
        List<List<Double>> points = new ArrayList<>();
        for (Stroke stroke : moved) {
            double[] at = Points.parse(stroke.getPoints());
            for (int i = 0; i < at.length; i++) {
                at[i] += i % 2 == 0 ? cmd.dx() : cmd.dy();
            }
            List<Double> shifted = Points.boxed(at);
            PointValues.requireStroke(shifted);
            points.add(shifted);
        }
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < moved.size(); i++) {
            Stroke stroke = moved.get(i);
            boolean playersKnew = playersSee(stroke);
            stroke.setPoints(PointValues.stored(points.get(i)));
            events.add(BoardEvent.strokeUpdated(mapId, StrokeDto.from(strokes.save(stroke)), playersKnew));
        }
        return events;
    }

    /**
     * Puts drawings already made where the command says, each its own points (turned together, or put back as they
     * were), all of them or none, with the rights of {@link #eraseStroke}. One event per drawing.
     */
    public List<BoardEvent> placeStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                         PlaceStrokesCommand cmd) {
        access.requireMayDraw(actor, sessionId, mapId);
        List<PlaceStrokesCommand.Place> places = cmd.strokes() == null ? List.of() : cmd.strokes();
        if (places.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("Stroke is required");
        }
        List<Stroke> placed = listedStrokes(actor, mapId, places.stream().map(PlaceStrokesCommand.Place::id).toList());
        places.forEach(place -> PointValues.requireStroke(place.points()));
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < placed.size(); i++) {
            Stroke stroke = placed.get(i);
            boolean playersKnew = playersSee(stroke);
            stroke.setPoints(PointValues.stored(places.get(i).points()));
            events.add(BoardEvent.strokeUpdated(mapId, StrokeDto.from(strokes.save(stroke)), playersKnew));
        }
        return events;
    }

    /** Whether the players see the drawing as it is now. */
    private boolean playersSee(Stroke stroke) {
        StrokeDto drawing = StrokeDto.from(stroke);
        return fog.context(stroke.getMapId()).strokeVisible(drawing.playerDrawn(), drawing.points());
    }

    /**
     * The drawings listed, each once, at least one and at most {@link BoardValidation#MAX_STROKES_PER_COMMAND}, all on
     * the map; a player's only drawings made by players.
     */
    private List<Stroke> listedStrokes(ParticipantPrincipal actor, UUID mapId, List<UUID> ids) {
        if (ids == null || ids.isEmpty()) {
            throw Errors.badRequest("Strokes are required");
        }
        if (ids.size() > MAX_STROKES_PER_COMMAND) {
            throw Errors.badRequest("Too many strokes at once");
        }
        if (ids.stream().anyMatch(Objects::isNull) || ids.stream().distinct().count() != ids.size()) {
            throw Errors.badRequest("Each stroke can be listed once");
        }
        List<Stroke> listed = ids.stream().map(id -> strokes.findById(id).filter(s -> s.getMapId().equals(mapId))
                .orElseThrow(() -> Errors.notFound("Stroke not found"))).toList();
        if (!actor.isGm() && listed.stream().anyMatch(s -> !s.isPlayerDrawn())) {
            throw Errors.forbidden("Players can only change drawings made by players");
        }
        return listed;
    }

    /**
     * Erases the parts of drawings that a sweep of the eraser touched: what is left of each stays as drawings of their
     * own, in its place in the stack and by whoever drew it. The same drawings may be erased as with
     * {@link #eraseStroke}; others the sweep passes over are left alone. One event for each drawing touched.
     */
    public List<BoardEvent> eraseAlong(ParticipantPrincipal actor, UUID sessionId, UUID mapId, EraseAlongCommand cmd) {
        access.requireMayDraw(actor, sessionId, mapId);
        List<Double> sweep = cmd.path();
        PointValues.require(sweep, 2 * MAX_ERASE_POINTS, "Invalid eraser path");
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
        // A player's pieces are held to the limits in force, as so many small ones would be drawn past them
        (actor.isGm() ? room.forWhatWasThere() : room).requireStrokeRoomToErase(mapId, more, morePlayers);
        UndoStash.Deleted undoable = undo.entry(cmd.undoId(), sessionId, mapId, actor.participantId());
        List<BoardEvent> events = new ArrayList<>();
        left.forEach((id, pieces) -> events.add(replace(strokes.findById(id).orElseThrow(), pieces, undoable)));
        return events;
    }

    /** Puts the pieces left of a drawing in its place. */
    private BoardEvent replace(Stroke stroke, List<double[]> pieces, UndoStash.@Nullable Deleted undoable) {
        strokes.delete(stroke);
        List<StrokeDto> rest = new ArrayList<>();
        List<UUID> added = new ArrayList<>();
        for (double[] points : pieces) {
            Stroke piece = new Stroke(stroke.getSessionId(), stroke.getMapId(), stroke.getColor(), stroke.getWidth(),
                    PointValues.stored(Points.boxed(points)), stroke.isPlayerDrawn());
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
        return BoardEvent.strokeSplit(stroke.getMapId(), stroke.getId(), rest, playersSee(stroke));
    }

    /** GM only: removes every drawing, the GM's and the players', keeping them under {@code undoId} (null: not). */
    public BoardEvent clearStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID undoId) {
        access.gmMap(actor, sessionId, mapId);
        List<Stroke> all = strokes.findByMapIdOrderByCreatedAt(mapId);
        boolean playersKnew = all.stream().anyMatch(this::playersSee);
        strokes.deleteAll(all);
        undo.keep(undoId, actor, sessionId, mapId, kept -> kept.strokes.addAll(all));
        return BoardEvent.strokesCleared(mapId, playersKnew);
    }

    /**
     * The GM, and players when they may draw: removes all drawings made by players, and nothing else, keeping them
     * under {@code undoId} (null: not).
     */
    public BoardEvent clearPlayerStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID undoId) {
        access.requireMayDraw(actor, sessionId, mapId);
        List<Stroke> players = strokes.findByMapIdOrderByCreatedAt(mapId).stream()
                .filter(Stroke::isPlayerDrawn)
                .toList();
        strokes.deleteAll(players);
        undo.keep(undoId, actor, sessionId, mapId, kept -> kept.strokes.addAll(players));
        return BoardEvent.playerStrokesCleared(mapId);
    }

    /**
     * Anybody who may draw: removes the drawings they made themselves on the map, one erase event each, keeping them
     * under {@code undoId} (null: not).
     */
    public @NonNull List<BoardEvent> clearMyStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                                    UUID undoId) {
        access.requireMayDraw(actor, sessionId, mapId);
        List<Stroke> mine = strokes.findByMapIdAndAuthorParticipantId(mapId, actor.participantId());
        strokes.deleteAll(mine);
        undo.keep(undoId, actor, sessionId, mapId, kept -> kept.strokes.addAll(mine));
        return mine.stream().map(s -> BoardEvent.strokeErased(mapId, s.getId(), playersSee(s))).toList();
    }

    /**
     * Somebody measures with the ruler on a map they may see, or takes their measure away. A player's measure is
     * shown to everybody; a game master's only to the game masters unless they show it, decided by who they are
     * rather than by what their browser says, so the GM's look at the player view does not give it away.
     */
    @Transactional(readOnly = true)
    public BoardEvent measure(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MeasureCommand cmd) {
        access.anyMapFor(actor, sessionId, mapId);
        boolean shown = !actor.isGm() || cmd.isShown();
        if (cmd.cleared()) {
            return BoardEvent.measured(mapId, new MeasureDto(actor.participantId(), null, null, null, null, true,
                    shown, 0, 0));
        }
        return BoardEvent.measured(mapId, new MeasureDto(actor.participantId(), coordinate(cmd.fromX()),
                coordinate(cmd.fromY()), coordinate(cmd.toX()), coordinate(cmd.toY()), cmd.isEnded(), shown,
                BoardValidation.elevationOrGround(cmd.fromElevation()),
                BoardValidation.elevationOrGround(cmd.toElevation())));
    }

    /**
     * Somebody places an area template on a map they may see, or takes theirs away. Like a measure, a player's is
     * shown to everybody and a game master's only to the game masters unless they show it, decided by who they are.
     * The token it starts from is only named, never looked at: the browsers look it up among the tokens they have.
     */
    @Transactional(readOnly = true)
    public BoardEvent template(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TemplateCommand cmd) {
        access.mapFor(actor, sessionId, mapId);
        boolean shown = !actor.isGm() || cmd.isShown();
        if (cmd.cleared()) {
            return BoardEvent.templatePlaced(mapId, TemplateDto.cleared(actor.participantId(), shown, null));
        }
        Integer originSize = cmd.originSize();
        if (originSize != null && (originSize < 1 || originSize > MAX_TEMPLATE_ORIGIN)) {
            throw Errors.badRequest("A template starts from a footprint of 1 to " + MAX_TEMPLATE_ORIGIN + " squares");
        }
        Double size = cmd.size();
        if (cmd.shape() == TemplateShape.LINE_OF_FIRE) {
            if (size == null || !Double.isFinite(size) || size < 0 || size > MAX_LINE_OF_FIRE_SQUARES) {
                throw Errors.badRequest("A line of fire is 0 to " + MAX_LINE_OF_FIRE_SQUARES + " squares long");
            }
        } else if (size == null || !Double.isFinite(size) || size < MIN_TEMPLATE_SQUARES
                || size > MAX_TEMPLATE_SQUARES) {
            throw Errors.badRequest("A template is " + MIN_TEMPLATE_SQUARES + " to " + MAX_TEMPLATE_SQUARES
                    + " squares");
        }
        return BoardEvent.templatePlaced(mapId, new TemplateDto(actor.participantId(), cmd.shape(),
                coordinate(cmd.originX()), coordinate(cmd.originY()), originSize, cmd.originTokenId(),
                coordinate(cmd.towardX()), coordinate(cmd.towardY()), round(size), cmd.isEnded(), shown, null,
                BoardValidation.elevationOrGround(cmd.originElevation()),
                BoardValidation.elevationOrGround(cmd.towardElevation())));
    }

    /**
     * A game master takes away another's area template on a map, one a player left behind, say. The players hear of
     * it when they saw it.
     */
    @Transactional(readOnly = true)
    public BoardEvent clearTemplate(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                    TemplateClearCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        if (cmd.participantId() == null) {
            throw Errors.badRequest("Whose template is missing");
        }
        return BoardEvent.templatePlaced(mapId, TemplateDto.cleared(cmd.participantId(), cmd.isShown(),
                actor.participantId()));
    }

    /** A point's coordinate of a measure, rounded; one missing (a measure half given) is refused. */
    private static double coordinate(Double value) {
        if (value == null) {
            throw Errors.badRequest("Coordinate out of range");
        }
        requireCoordinate(value);
        return round(value);
    }

    /**
     * Anyone points at a spot on a map they can see. Only the GM can also pull everybody's view there; a player
     * asking for it just pings.
     */
    @Transactional(readOnly = true)
    public BoardEvent ping(ParticipantPrincipal actor, UUID sessionId, UUID mapId, PingCommand cmd) {
        access.anyMapFor(actor, sessionId, mapId);
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        return BoardEvent.ping(mapId, new PingDto(actor.participantId(), round(cmd.x()), round(cmd.y()),
                actor.isGm() && cmd.pulls()));
    }
}
