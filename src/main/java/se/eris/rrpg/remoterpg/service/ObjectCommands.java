package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.ObjectFrame;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.ReorderObjectsCommand;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;
import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * Objects on a map: furniture, rocks, darkness and the like, with their look and whether they block the view. The
 * walls that belong to an object (a house's walls, door and windows) go along with it: moved, turned, resized,
 * duplicated and deleted with it, so the commands that do that give the events of its walls after the object's own.
 */
@Service
@Transactional
public class ObjectCommands {

    private final BoardAccess access;
    private final StoredImageRepository images;
    private final MapObjectRepository objects;
    private final WallRepository walls;
    private final FogService fog;
    /** What was deleted lately, for its deleter to put back. */
    private final DragSnapshots drags;
    private final UndoStash undo;

    public ObjectCommands(BoardAccess access, StoredImageRepository images, MapObjectRepository objects,
                          WallRepository walls, FogService fog, UndoStash undo, DragSnapshots drags) {
        this.drags = drags;
        this.access = access;
        this.images = images;
        this.objects = objects;
        this.walls = walls;
        this.fog = fog;
        this.undo = undo;
    }

    /**
     * GM only: places an object, with or without an image, on the map, on top of the other objects. New objects are hidden from the players, and
     * only the GM moves them.
     */
    public BoardEvent addObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddObjectCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        String name = objectName(cmd.name());
        requireImage(sessionId, cmd.imageId());
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        if (cmd.color() != null) {
            requireColor(cmd.color());
        }
        if (objects.countByMapId(mapId) >= MAX_OBJECTS_PER_MAP) {
            throw Errors.badRequest("Too many objects");
        }
        double width = objectSize(cmd.width());
        MapObject object = new MapObject(sessionId, mapId, name, cmd.imageId(), cmd.x(), cmd.y(), width,
                cmd.round() ? width : objectSize(cmd.height()), objects.maxStackOrder(mapId) + 1);
        object.setRound(cmd.round());
        if (cmd.color() != null) {
            object.setColor(cmd.color().toLowerCase(Locale.ROOT));
        }
        object.setDescription(description(cmd.description()));
        object = objects.save(object);
        return BoardEvent.objectAdded(mapId, MapObjectDto.from(object));
    }

    /**
     * GM only: a copy of an object, with everything but its id, one square right of and below it (as far as the
     * coordinates allow) and on top of the other objects, with the id the client chose for it, if any. It shows the
     * same picture, not a copy of it, and starts hidden from the players and unlocked, like any new object, so it can
     * be put in place.
     */
    public List<BoardEvent> duplicateObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                            DuplicateObjectCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        if (cmd.objectId() == null) {
            throw Errors.badRequest("Object id is required");
        }
        MapObject original = objects.findByIdAndMapId(cmd.objectId(), mapId)
                .orElseThrow(() -> Errors.notFound("Object not found"));
        if (cmd.copyId() != null && objects.existsById(cmd.copyId())) {
            throw Errors.badRequest("Object already exists");
        }
        if (objects.countByMapId(mapId) >= MAX_OBJECTS_PER_MAP) {
            throw Errors.badRequest("Too many objects");
        }
        List<Wall> originalWalls = walls.findByObjectIdOrderByCreatedAt(original.getId());
        if (!originalWalls.isEmpty() && walls.countByMapId(mapId) + originalWalls.size() > MAX_WALLS_PER_MAP) {
            throw Errors.badRequest("Too many walls");
        }
        MapObject copy = new MapObject(sessionId, mapId, original.getName(), original.getImageId(),
                offset(original.getX()), offset(original.getY()), original.getWidth(), original.getHeight(),
                objects.maxStackOrder(mapId) + 1);
        if (cmd.copyId() != null) {
            copy.setId(cmd.copyId());
        }
        copy.setDescription(original.getDescription());
        copy.setOverheadImageId(original.getOverheadImageId());
        copy.setColor(original.getColor());
        copy.setRotation(original.getRotation());
        copy.setPlayersCanMove(original.isPlayersCanMove());
        copy.setBlocksVision(original.isBlocksVision());
        copy.setVisionLimit(original.getVisionLimit());
        copy.setLight(original.getLight());
        copy.setOpacity(original.getOpacity());
        copy.setRound(original.isRound());
        copy = objects.save(copy);
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.objectAdded(mapId, MapObjectDto.from(copy)));
        ObjectFrame from = ObjectFrame.of(original);
        ObjectFrame to = ObjectFrame.of(copy);
        for (Wall wall : originalWalls) {
            double[] start = to.follow(from, wall.getX1(), wall.getY1());
            double[] end = to.follow(from, wall.getX2(), wall.getY2());
            Wall twin = new Wall(sessionId, mapId, round(start[0]), round(start[1]), round(end[0]), round(end[1]),
                    wall.getKind());
            twin.setDoorOpen(wall.isDoorOpen());
            twin.setRevealed(wall.isRevealed());
            twin.setColor(wall.getColor());
            twin.setObjectId(copy.getId());
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(walls.save(twin))));
        }
        if (copy.affectsVision() || !originalWalls.isEmpty()) {
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    /** A coordinate one square further on, kept within the allowed range. */
    private static double offset(double coordinate) {
        return Math.min(coordinate + SQUARE, MAX_COORDINATE);
    }

    /**
     * GM only: restacks the map's objects. The command lists every object, the top one first; an update goes out for
     * each object whose place changed.
     */
    public List<BoardEvent> reorderObjects(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                           ReorderObjectsCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        List<MapObject> all = objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId);
        List<UUID> topFirst = cmd.objectIds() == null ? List.of() : cmd.objectIds();
        Map<UUID, MapObject> byId = all.stream().collect(Collectors.toMap(MapObject::getId, o -> o));
        if (topFirst.size() != all.size() || !byId.keySet().equals(new HashSet<>(topFirst))) {
            throw Errors.badRequest("The object list is out of date");
        }
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < topFirst.size(); i++) {
            MapObject object = byId.get(topFirst.get(i));
            int stackOrder = topFirst.size() - i;
            if (object.getStackOrder() != stackOrder) {
                object.setStackOrder(stackOrder);
                objects.save(object);
                events.add(BoardEvent.objectUpdated(mapId, MapObjectDto.from(object)));
            }
        }
        return events;
    }

    /**
     * Moves and turns an object. Nobody may while it is locked; otherwise the GM always may, and a player only when
     * the GM lets players move it and they can see it.
     */
    public List<BoardEvent> moveObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                       MoveObjectCommand cmd) {
        access.mapFor(actor, sessionId, mapId);
        if (cmd.objectId() == null) {
            throw Errors.badRequest("Object id is required");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        if (!Double.isFinite(cmd.rotation())) {
            throw Errors.badRequest("Rotation out of range");
        }
        MapObject object = objects.findByIdAndMapId(cmd.objectId(), mapId)
                .orElseThrow(() -> Errors.notFound("Object not found"));
        if (object.isLocked()) {
            throw Errors.forbidden("The object is locked in place");
        }
        if (!actor.isGm() && !(object.isPlayersCanMove()
                && fog.context(mapId).objectVisible(MapObjectDto.from(object)))) {
            throw Errors.forbidden("The game master has not allowed players to move this object");
        }
        double rotation = rotation(cmd.rotation());
        List<BoardEvent> events = new ArrayList<>();
        // In-flight drag updates are only relayed; mutating the managed entity would flush them to the database.
        MapObjectDto checked = MapObjectDto.from(object);
        events.add(BoardEvent.objectMoved(mapId, checked.placed(cmd.x(), cmd.y(), rotation), cmd.done()));
        if (cmd.done()) {
            drags.forget(actor, object.getId());
        } else {
            // The rest of the drag is relayed from this, without the database (see DragSnapshots).
            drags.remember(actor, sessionId, mapId, object.getId(), checked);
        }
        if (cmd.done()) {
            ObjectFrame before = ObjectFrame.of(object);
            object.setX(cmd.x());
            object.setY(cmd.y());
            object.setRotation(rotation);
            objects.save(object);
            List<BoardEvent> moved = carryWalls(object, before);
            events.addAll(moved);
            if (object.affectsVision() || !moved.isEmpty()) {
                fog.autoRecalculate(mapId);
            }
        }
        return events;
    }

    /**
     * Puts the object's walls where they lie on it now that it is no longer where {@code before} says (moved, turned or
     * resized); the events of the walls that moved.
     */
    private List<BoardEvent> carryWalls(MapObject object, ObjectFrame before) {
        ObjectFrame after = ObjectFrame.of(object);
        if (after.equals(before)) {
            return List.of();
        }
        List<BoardEvent> events = new ArrayList<>();
        for (Wall wall : walls.findByObjectIdOrderByCreatedAt(object.getId())) {
            double[] start = after.follow(before, wall.getX1(), wall.getY1());
            double[] end = after.follow(before, wall.getX2(), wall.getY2());
            wall.setX1(round(start[0]));
            wall.setY1(round(start[1]));
            wall.setX2(round(end[0]));
            wall.setY2(round(end[1]));
            events.add(BoardEvent.wallUpdated(object.getMapId(), WallDto.from(walls.save(wall))));
        }
        return events;
    }

    /**
     * GM only: name, description, picture and overhead picture, size, whether players may move it, whether it is
     * locked in place, whether they can see it, whether it blocks the view, its form (rectangle or round), and its
     * color.
     */
    public List<BoardEvent> updateObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                         UpdateObjectCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        if (cmd.objectId() == null) {
            throw Errors.badRequest("Object id is required");
        }
        MapObject object = objects.findByIdAndMapId(cmd.objectId(), mapId)
                .orElseThrow(() -> Errors.notFound("Object not found"));
        String name = objectName(cmd.name());
        requireImage(sessionId, cmd.imageId());
        requireImage(sessionId, cmd.overheadImageId());
        if (cmd.color() != null) {
            requireColor(cmd.color());
        }
        double width = objectSize(cmd.width());
        double height = cmd.round() ? width : objectSize(cmd.height());
        Integer visionLimit = visionLimit(cmd.visionLimit());
        Light light = visionLimit == null ? light(cmd.light()) : null; // darkness gives no light
        boolean affectsVision = cmd.blocksVision() || visionLimit != null;
        boolean viewChanged = object.isBlocksVision() != cmd.blocksVision()
                || !Objects.equals(object.getVisionLimit(), visionLimit)
                || !Objects.equals(object.getLight(), light)
                || (affectsVision && (object.getWidth() != width || object.getHeight() != height
                || object.isRound() != cmd.round()));
        ObjectFrame before = ObjectFrame.of(object);
        object.setName(name);
        object.setImageId(cmd.imageId());
        object.setOverheadImageId(cmd.overheadImageId());
        object.setWidth(width);
        object.setHeight(height);
        object.setPlayersCanMove(cmd.playersCanMove());
        object.setRevealed(cmd.revealed());
        object.setBlocksVision(cmd.blocksVision());
        object.setVisionLimit(visionLimit);
        object.setLight(light);
        object.setRound(cmd.round());
        if (cmd.color() != null) {
            object.setColor(cmd.color().toLowerCase(Locale.ROOT));
        }
        if (cmd.description() != null) {
            object.setDescription(description(cmd.description()));
        }
        if (cmd.opacity() != null) {
            object.setOpacity(opacity(cmd.opacity()));
        }
        if (cmd.locked() != null) {
            object.setLocked(cmd.locked());
        }
        MapObject saved = objects.save(object);
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.objectUpdated(mapId, MapObjectDto.from(saved)));
        List<BoardEvent> resized = carryWalls(saved, before);
        events.addAll(resized);
        if (viewChanged || !resized.isEmpty()) {
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    /** GM only: deletes the object and its walls, kept together for the GM to put back (see {@link UndoService}). */
    public List<BoardEvent> removeObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                         RemoveObjectCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        if (cmd.objectId() == null) {
            throw Errors.badRequest("Object id is required");
        }
        MapObject object = objects.findByIdAndMapId(cmd.objectId(), mapId)
                .orElseThrow(() -> Errors.notFound("Object not found"));
        List<Wall> objectWalls = walls.findByObjectIdOrderByCreatedAt(object.getId());
        walls.deleteAll(objectWalls);
        objects.delete(object);
        undo.keep(cmd.undoId(), actor, sessionId, mapId, kept -> {
            kept.objects.add(object);
            kept.walls.addAll(objectWalls);
        });
        if (object.affectsVision() || !objectWalls.isEmpty()) {
            fog.autoRecalculate(mapId);
        }
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.objectRemoved(mapId, object.getId()));
        objectWalls.forEach(wall -> events.add(BoardEvent.wallRemoved(mapId, wall.getId())));
        return events;
    }

    /** An object's image must belong to the campaign; an object without one is drawn as a plain shape. */
    private void requireImage(UUID sessionId, UUID imageId) {
        if (imageId != null && !images.existsByIdAndSessionId(imageId, sessionId)) {
            throw Errors.badRequest("Unknown image");
        }
    }
}
