package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPieceCommand;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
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

    public WallCommands(BoardAccess access, WallRepository walls, FogService fog, UndoStash undo) {
        this.access = access;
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

    public BoardEvent addWall(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddWallCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        requireWallKindAndColor(cmd.kind(), cmd.color());
        requireWallSegment(cmd.x1(), cmd.y1(), cmd.x2(), cmd.y2());
        if (walls.countByMapId(mapId) >= MAX_WALLS_PER_MAP) {
            throw Errors.badRequest("Too many walls");
        }
        Wall wall = walls.save(withId(newWall(sessionId, mapId, cmd.x1(), cmd.y1(), cmd.x2(), cmd.y2(), cmd.kind(),
                cmd.color()), cmd.id()));
        fog.autoRecalculate(mapId);
        return BoardEvent.wallAdded(mapId, WallDto.from(wall));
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
        if (walls.countByMapId(mapId) + segments.size() > MAX_WALLS_PER_MAP) {
            throw Errors.badRequest("Too many walls");
        }
        List<BoardEvent> events = new ArrayList<>();
        for (AddWallsCommand.WallSegment s : segments) {
            Wall wall = walls.save(withId(newWall(sessionId, mapId, s.x1(), s.y1(), s.x2(), s.y2(), cmd.kind(),
                    cmd.color()), s.id()));
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(wall)));
        }
        fog.autoRecalculate(mapId);
        return events;
    }

    private void requireWallKindAndColor(WallKind kind, String color) {
        if (kind == null) {
            throw Errors.badRequest("Wall kind is required");
        }
        if (color != null) {
            requireWallColor(color);
        }
    }

    private void requireWallSegment(double x1, double y1, double x2, double y2) {
        requireCoordinate(x1);
        requireCoordinate(y1);
        requireCoordinate(x2);
        requireCoordinate(y2);
        if (Math.hypot(x2 - x1, y2 - y1) < 1) {
            throw Errors.badRequest("Wall is too short");
        }
    }

    private Wall newWall(UUID sessionId, UUID mapId, double x1, double y1, double x2, double y2, WallKind kind,
                         String color) {
        Wall wall = new Wall(sessionId, mapId, round(x1), round(y1), round(x2), round(y2), kind);
        wall.setColor(color == null ? null : color.toLowerCase(Locale.ROOT));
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

    public BoardEvent removeWall(ParticipantPrincipal actor, UUID sessionId, UUID mapId, WallIdCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, cmd);
        walls.delete(wall);
        undo.keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.walls.add(wall));
        fog.autoRecalculate(mapId);
        return BoardEvent.wallRemoved(mapId, wall.getId());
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
        List<BoardEvent> events = new ArrayList<>();
        UndoStash.Deleted undoable = undo.entry(cmd.undoId(), sessionId, mapId, actor.participantId());
        walls.delete(wall);
        if (undoable != null) {
            undoable.walls.add(wall);
        }
        events.add(BoardEvent.wallRemoved(mapId, wall.getId()));
        for (double[] kept : List.of(new double[]{0, piece[0]}, new double[]{piece[1], 1})) {
            double[] start = WallPieces.pointAt(segment, kept[0]);
            double[] end = WallPieces.pointAt(segment, kept[1]);
            if (Math.hypot(end[0] - start[0], end[1] - start[1]) < 1) {
                continue;
            }
            Wall rest = new Wall(sessionId, mapId, round(start[0]), round(start[1]), round(end[0]), round(end[1]),
                    WallKind.WALL);
            rest.setColor(wall.getColor());
            rest.setObjectId(wall.getObjectId());
            Wall saved = walls.save(rest);
            if (undoable != null) {
                undoable.addedWalls.add(saved.getId());
            }
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(saved)));
        }
        fog.autoRecalculate(mapId);
        return events;
    }

    private Wall findWall(UUID mapId, WallIdCommand cmd) {
        if (cmd.wallId() == null) {
            throw Errors.badRequest("Wall id is required");
        }
        return walls.findByIdAndMapId(cmd.wallId(), mapId)
                .orElseThrow(() -> Errors.notFound("Wall not found"));
    }

    /** A new wall with the id the client made for it, so it can remove it again to undo building it. */
    private Wall withId(Wall wall, UUID id) {
        if (id != null) {
            if (walls.existsById(id)) {
                throw Errors.badRequest("A wall with that id exists");
            }
            wall.setId(id);
        }
        return wall;
    }
}
