package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPieceCommand;
import se.eris.rrpg.remoterpg.dto.MoveWallsCommand;
import se.eris.rrpg.remoterpg.dto.PlaceWallsCommand;
import se.eris.rrpg.remoterpg.dto.StyleWallsCommand;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * Walls, doors and secret doors on a map, and the GM recalculating or resetting its fog of war.
 */
@Service
@Transactional
public class WallCommands {

    private final BoardAccess access;
    private final WallRepository walls;
    private final FogService fog;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;
    private final MapRoom room;

    public WallCommands(BoardAccess access, WallRepository walls, FogService fog, UndoStash undo, MapRoom room) {
        this.access = access;
        this.room = room;
        this.walls = walls;
        this.fog = fog;
        this.undo = undo;
    }

    /** The GM's "Update FoW" button. The resulting fog update is published by the fog service. */
    public void recalculateFog(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        access.gmMap(actor, sessionId, mapId);
        fog.recalculateNow(mapId);
    }

    /** The GM's "Reset FoW" button: forgets all exploration. The resulting fog update is published by the fog service. */
    public void resetExploration(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        access.gmMap(actor, sessionId, mapId);
        fog.resetExploration(mapId);
    }

    /**
     * Adds a wall, door, secret door or window. A door, secret door or window placed along plain walls takes their
     * place: the stretch of each it lies along is erased, and what is left on either side stays as walls of their own
     * (put back with the command's undo id, which is kept for a door, secret door or window even when it cut nothing).
     * The wall added comes first, then the walls it cut.
     */
    public List<BoardEvent> addWall(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddWallCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        requireWallKindAndColor(cmd.kind(), cmd.color());
        requireWallSegment(cmd.x1(), cmd.y1(), cmd.x2(), cmd.y2());
        Wall wall = withId(newWall(sessionId, mapId, cmd.x1(), cmd.y1(), cmd.x2(), cmd.y2(), cmd.kind(),
                cmd.color(), cmd.thickness(), cmd.cap()), cmd.id());
        Map<Wall, List<Segment>> cut = new LinkedHashMap<>();
        if (cmd.kind() != WallKind.WALL) {
            for (Wall under : walls.findByMapIdOrderByCreatedAt(mapId)) {
                double[] stretch = under.getKind() == WallKind.WALL
                        ? WallPieces.stretchUnder(under.segment(), wall.segment()) : null;
                if (stretch != null) {
                    cut.put(under, WallPieces.left(under.segment(), List.<double[]>of(stretch)));
                }
            }
        }
        room.requireWallRoom(mapId, 1 + cut.values().stream().mapToLong(pieces -> pieces.size() - 1).sum());
        List<BoardEvent> removed = fog.wallsRemoved(mapId, cut.keySet());
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.wallAdded(mapId, WallDto.from(walls.save(wall))));
        // A wall deleted since the last recalculation may have had the client's id; what was seen of it is not this
        fog.forgetSeenWalls(mapId, cmd.id() == null ? List.of() : List.of(cmd.id()));
        if (cmd.kind() != WallKind.WALL) {
            // kept even when nothing was cut, so that the client's Undo of the door always finds it
            UndoStash.Deleted undoable = undo.entry(cmd.undoId(), sessionId, mapId, actor.participantId());
            events.addAll(replace(cut, removed, undoable));
        }
        fog.autoRecalculate(mapId);
        return events;
    }

    /** Adds all segments or none, recalculating the fog once; one event per segment. */
    public List<BoardEvent> addWalls(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddWallsCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        requireWallKindAndColor(cmd.kind(), cmd.color());
        List<AddWallsCommand.WallSegment> segments = cmd.segments();
        if (segments == null || segments.isEmpty()) {
            throw Errors.badRequest("Walls are required");
        }
        if (segments.size() > MAX_WALLS_PER_COMMAND) {
            throw Errors.badRequest("Too many walls at once");
        }
        for (AddWallsCommand.WallSegment s : segments) {
            if (s == null) {
                throw Errors.badRequest("Wall is required");
            }
            requireWallSegment(s.x1(), s.y1(), s.x2(), s.y2());
        }
        room.requireWallRoom(mapId, segments.size());
        List<BoardEvent> events = new ArrayList<>();
        for (AddWallsCommand.WallSegment s : segments) {
            Wall wall = walls.save(withId(newWall(sessionId, mapId, s.x1(), s.y1(), s.x2(), s.y2(), cmd.kind(),
                    cmd.color(), cmd.thickness(), cmd.cap()), s.id()));
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(wall)));
        }
        // As in addWall: what was seen of a deleted wall with one of the client's ids is not of these
        fog.forgetSeenWalls(mapId, segments.stream().map(AddWallsCommand.WallSegment::id).filter(Objects::nonNull)
                .toList());
        fog.autoRecalculate(mapId);
        return events;
    }

    private void requireWallKindAndColor(WallKind kind, @Nullable String color) {
        if (kind == null) {
            throw Errors.badRequest("Wall kind is required");
        }
        if (color != null) {
            requireWallColor(color);
        }
    }

    /**
     * A new wall; without a thickness, thin, and without ends, round (they matter for plain walls and hidden secret
     * doors, which look alike).
     */
    private Wall newWall(UUID sessionId, UUID mapId, double x1, double y1, double x2, double y2, WallKind kind,
                         @Nullable String color, @Nullable WallThickness thickness, @Nullable WallCap cap) {
        Wall wall = new Wall(sessionId, mapId, round(x1), round(y1), round(x2), round(y2), kind);
        wall.setColor(color == null ? null : color.toLowerCase(Locale.ROOT));
        wall.setThickness(thickness == null ? WallThickness.THIN : thickness);
        wall.setCap(cap == null ? WallCap.ROUND : cap);
        return wall;
    }

    /** Opens a closed door or window, or closes an open one. */
    public BoardEvent toggleDoor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, WallIdCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, cmd);
        if (!wall.isOpenable()) {
            throw Errors.badRequest("Only doors and windows can be opened; reveal a secret door first");
        }
        wall.setDoorOpen(!wall.isDoorOpen());
        Wall saved = walls.save(wall);
        fog.autoRecalculate(mapId);
        return BoardEvent.wallUpdated(mapId, WallDto.from(saved));
    }

    /** Reveals a secret door: it then works as a door, which players see once its center is explored. */
    public BoardEvent revealSecretDoor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, WallIdCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, cmd);
        if (wall.getKind() != WallKind.SECRET_DOOR || wall.isRevealed()) {
            throw Errors.badRequest("Only hidden secret doors can be revealed");
        }
        wall.reveal();
        return BoardEvent.wallUpdated(mapId, WallDto.from(walls.save(wall)));
    }

    /**
     * Hides a found secret door again: it is closed, and the players see it as a plain wall again (see
     * {@code PlayerFilter}), as if it had never been found. An open one no longer lets the PCs see through it.
     */
    public BoardEvent hideSecretDoor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, WallIdCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, cmd);
        if (wall.getKind() != WallKind.SECRET_DOOR || !wall.isRevealed()) {
            throw Errors.badRequest("Only found secret doors can be hidden again");
        }
        boolean wasOpen = wall.isDoorOpen();
        boolean playersKnew = fog.playerView(mapId, WallDto.from(wall)) != null;
        wall.hide();
        Wall saved = walls.save(wall);
        if (wasOpen) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.wallUpdated(mapId, WallDto.from(saved), playersKnew);
    }

    /**
     * Changes how walls already drawn look (their thickness, ends and color, each left as it is when not given), all of
     * them or none; only the look, so the fog stays as it is. One event per wall.
     */
    public List<BoardEvent> styleWalls(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                       StyleWallsCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        String color = cmd.color();
        if (color != null && !color.isEmpty()) {
            requireWallColor(color);
        }
        List<Wall> styled = listedWalls(mapId, cmd.wallIds());
        List<BoardEvent> events = new ArrayList<>();
        for (Wall wall : styled) {
            if (cmd.thickness() != null) {
                wall.setThickness(cmd.thickness());
            }
            if (cmd.cap() != null) {
                wall.setCap(cmd.cap());
            }
            if (color != null) {
                wall.setColor(color.isEmpty() ? null : color.toLowerCase(Locale.ROOT));
            }
            events.add(BoardEvent.wallUpdated(mapId, WallDto.from(walls.save(wall))));
        }
        return events;
    }

    /**
     * Moves walls already drawn together, by the same distance, all of them or none (a wall moved off the board is
     * refused); the fog follows, and what the PCs saw of the walls is forgotten until they look at them where they are
     * now ({@link FogService#forgetSeenWalls}). One event per wall.
     */
    public List<BoardEvent> moveWalls(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                      MoveWallsCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        List<Wall> moved = listedWalls(mapId, cmd.wallIds());
        double dx = cmd.dx();
        double dy = cmd.dy();
        for (Wall wall : moved) {
            requireWallSegment(wall.getX1() + dx, wall.getY1() + dy, wall.getX2() + dx, wall.getY2() + dy);
        }
        List<Boolean> playersKnew = moved.stream().map(wall -> fog.playerView(mapId, WallDto.from(wall)) != null)
                .toList();
        for (Wall wall : moved) {
            wall.setX1(round(wall.getX1() + dx));
            wall.setY1(round(wall.getY1() + dy));
            wall.setX2(round(wall.getX2() + dx));
            wall.setY2(round(wall.getY2() + dy));
        }
        return movedWallEvents(mapId, moved, playersKnew);
    }

    /**
     * Puts walls already drawn where the command says, each its own ends (turned together, or put back as they were),
     * all of them or none (a wall off the board, or too short, is refused); the fog follows, as for
     * {@link #moveWalls}. One event per wall.
     */
    public List<BoardEvent> placeWalls(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                       PlaceWallsCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        List<PlaceWallsCommand.Place> places = cmd.walls() == null ? List.of() : cmd.walls();
        if (places.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("Wall is required");
        }
        List<Wall> placed = listedWalls(mapId, places.stream().map(PlaceWallsCommand.Place::id).toList());
        for (PlaceWallsCommand.Place place : places) {
            requireWallSegment(place.x1(), place.y1(), place.x2(), place.y2());
        }
        List<Boolean> playersKnew = placed.stream().map(wall -> fog.playerView(mapId, WallDto.from(wall)) != null)
                .toList();
        for (int i = 0; i < placed.size(); i++) {
            Wall wall = placed.get(i);
            PlaceWallsCommand.Place place = places.get(i);
            wall.setX1(round(place.x1()));
            wall.setY1(round(place.y1()));
            wall.setX2(round(place.x2()));
            wall.setY2(round(place.y2()));
        }
        return movedWallEvents(mapId, placed, playersKnew);
    }

    /**
     * Saves walls that have moved, forgets what the PCs saw of them, and gives an event per wall that tells the players
     * who knew one ({@code playersKnew}, in the same order) and know nothing of it now that it is gone for them.
     */
    private List<BoardEvent> movedWallEvents(UUID mapId, List<Wall> moved, List<Boolean> playersKnew) {
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < moved.size(); i++) {
            events.add(BoardEvent.wallUpdated(mapId, WallDto.from(walls.save(moved.get(i))), playersKnew.get(i)));
        }
        fog.forgetSeenWalls(mapId, moved.stream().map(Wall::getId).toList());
        fog.autoRecalculate(mapId);
        return events;
    }

    /** The walls listed, each once, at least one and at most {@code MAX_WALLS_PER_COMMAND}; all on the map. */
    private @NonNull List<Wall> listedWalls(UUID mapId, List<UUID> ids) {
        if (ids == null || ids.isEmpty()) {
            throw Errors.badRequest("Walls are required");
        }
        if (ids.size() > MAX_WALLS_PER_COMMAND) {
            throw Errors.badRequest("Too many walls at once");
        }
        if (ids.stream().distinct().count() != ids.size()) {
            throw Errors.badRequest("Each wall can be listed once");
        }
        return ids.stream().map(id -> findWall(mapId, new WallIdCommand(id))).toList();
    }

    public BoardEvent removeWall(ParticipantPrincipal actor, UUID sessionId, UUID mapId, WallIdCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, cmd);
        BoardEvent removed = fog.wallsRemoved(mapId, List.of(wall)).getFirst();
        walls.delete(wall);
        undo.keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.walls.add(wall));
        fog.autoRecalculate(mapId);
        return removed;
    }

    /**
     * Erases only the stretch of a plain wall around a point, between the nearest places where other walls, doors or
     * windows cross or touch it; what is left of the wall on either side stays as walls of their own. Doors and
     * windows are always erased whole.
     */
    public List<BoardEvent> eraseWallPiece(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                           EraseWallPieceCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, new WallIdCommand(cmd.wallId()));
        if (wall.getKind() != WallKind.WALL) {
            throw Errors.badRequest("Only plain walls can be erased in pieces");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        Segment segment = wall.segment();
        List<Segment> others = walls.findByMapIdOrderByCreatedAt(mapId).stream()
                .filter(w -> !w.getId().equals(wall.getId()))
                .map(Wall::segment)
                .toList();
        double[] piece = WallPieces.pieceAt(segment, others, cmd.x(), cmd.y());
        List<Segment> left = WallPieces.left(segment, List.of(piece));
        room.forWhatWasThere().requireWallRoomToErase(mapId, left.size() - 1);
        UndoStash.Deleted undoable = undo.entry(cmd.undoId(), sessionId, mapId, actor.participantId());
        List<BoardEvent> events = replace(Map.of(wall, left), fog.wallsRemoved(mapId, List.of(wall)), undoable);
        fog.autoRecalculate(mapId);
        return events;
    }

    /**
     * Erases stretches of plain walls; what is left of each stays as walls of their own. A wall that is gone already
     * is passed over. Doors and windows are always erased whole. All or nothing, recalculating the fog once.
     */
    public List<BoardEvent> eraseWallParts(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                           EraseWallPartsCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        List<EraseWallPartsCommand.Part> parts = cmd.parts();
        if (parts == null || parts.isEmpty()) {
            throw Errors.badRequest("Wall parts are required");
        }
        if (parts.size() > MAX_WALLS_PER_COMMAND) {
            throw Errors.badRequest("Too many walls at once");
        }
        Map<UUID, List<double[]>> erased = new LinkedHashMap<>();
        for (EraseWallPartsCommand.Part part : parts) {
            requireWallPart(part);
            if (erased.put(part.wallId(), spansOf(part)) != null) {
                throw Errors.badRequest("Each wall can be listed once");
            }
        }
        Map<Wall, List<Segment>> left = new LinkedHashMap<>();
        long more = 0;
        for (Map.Entry<UUID, List<double[]>> entry : erased.entrySet()) {
            Wall wall = walls.findByIdAndMapId(entry.getKey(), mapId).orElse(null);
            if (wall == null) {
                continue;
            }
            if (wall.getKind() != WallKind.WALL) {
                throw Errors.badRequest("Only plain walls can be erased in pieces");
            }
            List<Segment> pieces = WallPieces.left(wall.segment(), entry.getValue());
            left.put(wall, pieces);
            more += pieces.size() - 1;
        }
        room.forWhatWasThere().requireWallRoomToErase(mapId, more);
        if (left.isEmpty()) {
            return List.of();
        }
        UndoStash.Deleted undoable = undo.entry(cmd.undoId(), sessionId, mapId, actor.participantId());
        List<BoardEvent> events = replace(left, fog.wallsRemoved(mapId, left.keySet()), undoable);
        fog.autoRecalculate(mapId);
        return events;
    }

    private void requireWallPart(EraseWallPartsCommand.Part part) {
        if (part == null || part.wallId() == null || part.spans() == null || part.spans().isEmpty()) {
            throw Errors.badRequest("Wall part is required");
        }
        if (part.spans().size() > MAX_SPANS_PER_WALL) {
            throw Errors.badRequest("Too many wall parts at once");
        }
        for (EraseWallPartsCommand.Span span : part.spans()) {
            // Written so that NaN is refused too.
            if (span == null || !(span.from() >= 0 && span.from() < span.to() && span.to() <= 1)) {
                throw Errors.badRequest("Invalid wall part");
            }
        }
    }

    private static @NonNull List<double[]> spansOf(EraseWallPartsCommand.Part part) {
        return part.spans().stream().map(span -> new double[]{span.from(), span.to()}).toList();
    }

    /** Puts the pieces left of each wall in its place; {@code removed} are the events of the walls gone, in order. */
    private List<BoardEvent> replace(Map<Wall, List<Segment>> left, List<BoardEvent> removed,
                                     UndoStash.@Nullable Deleted undoable) {
        List<BoardEvent> events = new ArrayList<>();
        Iterator<BoardEvent> gone = removed.iterator();
        left.forEach((wall, pieces) -> events.addAll(replace(wall, pieces, undoable, gone.next())));
        return events;
    }

    /** Puts the pieces left of a wall in its place; {@code removed} is the event of the wall gone. */
    private List<BoardEvent> replace(Wall wall, List<Segment> pieces, UndoStash.@Nullable Deleted undoable,
                                     BoardEvent removed) {
        List<BoardEvent> events = new ArrayList<>();
        walls.delete(wall);
        if (undoable != null) {
            undoable.walls.add(wall);
        }
        events.add(removed);
        for (Segment piece : pieces) {
            Wall rest = new Wall(wall.getSessionId(), wall.getMapId(), round(piece.x1()), round(piece.y1()),
                    round(piece.x2()), round(piece.y2()), WallKind.WALL);
            rest.setColor(wall.getColor());
            rest.setThickness(wall.getThickness());
            rest.setCap(wall.getCap());
            rest.setObjectId(wall.getObjectId());
            Wall saved = walls.save(rest);
            if (undoable != null) {
                undoable.addedWalls.add(saved.getId());
            }
            events.add(BoardEvent.wallAdded(wall.getMapId(), WallDto.from(saved)));
        }
        return events;
    }

    private Wall findWall(UUID mapId, WallIdCommand cmd) {
        return requireOnMap(walls, cmd.wallId(), mapId, "Wall");
    }

    /** A new wall with the id the client made for it, so it can remove it again to undo building it. */
    private Wall withId(Wall wall, @Nullable UUID id) {
        requireNewId(walls, undo, id, "A wall with that id exists");
        if (id != null) {
            wall.setId(id);
        }
        return wall;
    }
}
