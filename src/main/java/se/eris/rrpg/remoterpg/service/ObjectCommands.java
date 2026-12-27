package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.ObjectFrame;
import se.eris.rrpg.remoterpg.domain.Stairs;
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
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;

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
    private final MapObjectRepository objects;
    private final WallRepository walls;
    private final FogService fog;
    /** The drags under way, whose steps are relayed without reading the database. */
    private final DragSnapshots drags;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;
    private final MapRoom room;
    private final StairsTags tags;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public ObjectCommands(BoardAccess access, MapObjectRepository objects, WallRepository walls, FogService fog,
                          UndoStash undo, DragSnapshots drags, MapRoom room, StairsTags tags, Limits limits) {
        this.limits = limits;
        this.tags = tags;
        this.drags = drags;
        this.room = room;
        this.access = access;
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
        limits.requireLength(Limit.OBJECT_NAME_LENGTH, "Object name", name, null);
        // An object without a picture is drawn as a plain shape.
        access.requireImageOrNone(sessionId, cmd.imageId());
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        if (cmd.color() != null) {
            requireColor(cmd.color());
        }
        room.requireObjectRoom(mapId, 1);
        double width = objectSize(cmd.width());
        MapObject object = new MapObject(sessionId, mapId, name, cmd.imageId(), cmd.x(), cmd.y(), width,
                cmd.round() ? width : objectSize(cmd.height()), objects.maxStackOrder(mapId) + 1);
        object.setRound(cmd.round());
        if (cmd.color() != null) {
            object.setColor(cmd.color().toLowerCase(Locale.ROOT));
        }
        String description = description(cmd.description());
        limits.requireLength(Limit.DESCRIPTION_LENGTH, "Description", description, null);
        object.setDescription(description);
        object = objects.save(object);
        return BoardEvent.objectAdded(mapId, MapObjectDto.from(object));
    }

    /**
     * GM only: a copy of an object, with everything but its id, one square right of and below it (as far as the
     * coordinates allow) and on top of the other objects, with the id the client chose for it, if any. It shows the
     * same picture, not a copy of it, has the tags of stairs only on another map, and starts hidden from the players and unlocked, like any new object, so it can
     * be put in place.
     */
    public List<BoardEvent> duplicateObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                            DuplicateObjectCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        // Pasted from another map of the campaign: the GM's too.
        UUID fromMapId = cmd.fromMapId() == null ? mapId : cmd.fromMapId();
        if (!fromMapId.equals(mapId)) {
            access.gmMap(actor, sessionId, fromMapId);
        }
        MapObject original = object(fromMapId, cmd.objectId());
        if ((cmd.x() == null) != (cmd.y() == null)) {
            throw Errors.badRequest("Both x and y, or neither");
        }
        if (cmd.x() != null) {
            requireCoordinate(cmd.x());
            requireCoordinate(cmd.y());
        }
        requireNewId(objects, undo, cmd.copyId(), "Object already exists");
        room.requireObjectRoom(mapId, 1);
        room.requireLightRoom(mapId, original.getLight() == null ? 0 : 1, original.isDarkness() ? 1 : 0);
        List<Wall> originalWalls = walls.findByObjectIdOrderByCreatedAt(original.getId());
        room.requireWallRoom(mapId, originalWalls.size());
        double x = cmd.x() == null ? offset(original.getX()) : round(cmd.x());
        double y = cmd.y() == null ? offset(original.getY()) : round(cmd.y());
        MapObject copy = new MapObject(sessionId, mapId, original.getName(), original.getImageId(), x, y,
                original.getWidth(), original.getHeight(), objects.maxStackOrder(mapId) + 1);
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
        // Stairs copied on their own map lead nowhere yet; on another map a copied floor's lead to each other as before
        StairsTags.Fitting fitting = tags.fitting(mapId, copy.getId(),
                fromMapId.equals(mapId) ? Stairs.NONE : original.getStairs());
        copy.setStairs(fitting.stairs());
        copy = objects.save(copy);
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.objectAdded(mapId, MapObjectDto.from(copy), fitting.takenTags()));
        events.addAll(tags.othersChanged(mapId, copy.getId(), Stairs.NONE, copy.getStairs()));
        ObjectFrame from = ObjectFrame.of(original);
        ObjectFrame to = ObjectFrame.of(copy);
        for (Wall wall : originalWalls) {
            double[] ends = followed(wall, from, to);
            Wall twin = new Wall(sessionId, mapId, ends[0], ends[1], ends[2], ends[3], wall.getKind());
            twin.setDoorOpen(wall.isDoorOpen());
            twin.setRevealed(wall.isRevealed());
            twin.setColor(wall.getColor());
            twin.setThickness(wall.getThickness());
            twin.setCap(wall.getCap());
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
        List<MapObject> topFirst = OrderedLists.inListedOrder(cmd.objectIds(),
                objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId), MapObject::getId,
                "The object list is out of date");
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < topFirst.size(); i++) {
            MapObject object = topFirst.get(i);
            int stackOrder = topFirst.size() - i;
            if (object.getStackOrder() != stackOrder) {
                boolean playersKnew = playersSee(object);
                object.setStackOrder(stackOrder);
                objects.save(object);
                events.add(BoardEvent.objectUpdated(mapId, MapObjectDto.from(object), playersKnew));
            }
        }
        return events;
    }

    /**
     * Moves and turns an object. Nobody may while it is locked; otherwise the GM always may, and a player only when
     * the GM lets players move it and they can see it. Stairs they never move, tag matched or not: where stairs
     * lead is the GM's to say.
     */
    public List<BoardEvent> moveObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                       MoveObjectCommand cmd) {
        access.mapFor(actor, sessionId, mapId);
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        requireRotation(cmd.rotation());
        MapObject object = object(mapId, cmd.objectId());
        if (object.isLocked()) {
            throw Errors.forbidden("The object is locked in place");
        }
        access.requireNotFrozen(actor, sessionId);
        if (!actor.isGm() && !(object.isPlayersCanMove() && object.getStairs().goNowhere()
                && fog.context(mapId).objectVisible(MapObjectDto.from(object)))) {
            throw Errors.forbidden("The game master has not allowed players to move this object");
        }
        double rotation = rotation(cmd.rotation());
        List<BoardEvent> events = new ArrayList<>();
        // In-flight drag updates are only relayed; mutating the managed entity would flush them to the database.
        MapObjectDto checked = MapObjectDto.from(object);
        MapObjectDto placed = checked.placed(cmd.x(), cmd.y(), rotation);
        events.add(cmd.done() ? BoardEvent.objectPutDown(mapId, placed, playersSee(object))
                : BoardEvent.objectMoved(mapId, placed, false));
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
     * resized), and forgets what the PCs saw of them ({@link FogService#forgetSeenWalls}); the events of the walls that
     * moved.
     */
    private List<BoardEvent> carryWalls(MapObject object, ObjectFrame before) {
        ObjectFrame after = ObjectFrame.of(object);
        if (after.equals(before)) {
            return List.of();
        }
        List<BoardEvent> events = new ArrayList<>();
        List<UUID> moved = new ArrayList<>();
        for (Wall wall : walls.findByObjectIdOrderByCreatedAt(object.getId())) {
            boolean playersKnew = fog.playerView(object.getMapId(), WallDto.from(wall)) != null;
            double[] ends = followed(wall, before, after);
            wall.setX1(ends[0]);
            wall.setY1(ends[1]);
            wall.setX2(ends[2]);
            wall.setY2(ends[3]);
            events.add(BoardEvent.wallUpdated(object.getMapId(), WallDto.from(walls.save(wall)), playersKnew));
            moved.add(wall.getId());
        }
        fog.forgetSeenWalls(object.getMapId(), moved);
        return events;
    }

    /**
     * Where the ends of a wall of an object that was at {@code from} lie once it is at {@code to}, kept to two
     * decimals: x1, y1, x2 and y2.
     */
    private static double @NonNull [] followed(Wall wall, ObjectFrame from, ObjectFrame to) {
        double[] start = to.follow(from, wall.getX1(), wall.getY1());
        double[] end = to.follow(from, wall.getX2(), wall.getY2());
        return new double[]{round(start[0]), round(start[1]), round(end[0]), round(end[1])};
    }

    /**
     * GM only: name, description, picture and overhead picture, size, whether players may move it, whether it is
     * locked in place, whether they can see it, whether it blocks the view, its form (rectangle or round), its
     * color, and where it leads up and down.
     */
    public List<BoardEvent> updateObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                         UpdateObjectCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        MapObject object = object(mapId, cmd.objectId());
        String name = objectName(cmd.name());
        limits.requireLength(Limit.OBJECT_NAME_LENGTH, "Object name", name, object.getName());
        access.requireImageOrNone(sessionId, cmd.imageId());
        access.requireImageOrNone(sessionId, cmd.overheadImageId());
        if (cmd.color() != null) {
            requireColor(cmd.color());
        }
        double width = objectSize(cmd.width());
        double height = cmd.round() ? width : objectSize(cmd.height());
        Integer visionLimit = visionLimit(cmd.visionLimit());
        Light light = visionLimit == null ? objectLight(cmd.light()) : null; // darkness gives no light
        room.requireLightRoom(mapId, (light == null ? 0 : 1) - (object.getLight() == null ? 0 : 1),
                (visionLimit == null ? 0 : 1) - (object.isDarkness() ? 1 : 0));
        boolean affectsVision = cmd.blocksVision() || visionLimit != null;
        boolean viewChanged = object.isBlocksVision() != cmd.blocksVision()
                || !Objects.equals(object.getVisionLimit(), visionLimit)
                || !Objects.equals(object.getLight(), light)
                || (affectsVision && (object.getWidth() != width || object.getHeight() != height
                || object.isRound() != cmd.round()));
        Stairs stairsBefore = object.getStairs();
        Stairs stairs = cmd.stairs() == null ? stairsBefore : StairsTags.checked(cmd.stairs());
        if (!stairs.equals(stairsBefore)) {
            tags.requireFree(mapId, object.getId(), stairs);
        }
        ObjectFrame before = ObjectFrame.of(object);
        boolean playersKnew = playersSee(object);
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
        object.setStairs(stairs);
        object.setRound(cmd.round());
        if (cmd.color() != null) {
            object.setColor(cmd.color().toLowerCase(Locale.ROOT));
        }
        if (cmd.description() != null) {
            String description = description(cmd.description());
            limits.requireLength(Limit.DESCRIPTION_LENGTH, "Description", description, object.getDescription());
            object.setDescription(description);
        }
        if (cmd.opacity() != null) {
            object.setOpacity(opacity(cmd.opacity()));
        }
        if (cmd.locked() != null) {
            object.setLocked(cmd.locked());
        }
        MapObject saved = objects.save(object);
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.objectUpdated(mapId, MapObjectDto.from(saved), playersKnew));
        events.addAll(tags.othersChanged(mapId, saved.getId(), stairsBefore, stairs));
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
        MapObject object = object(mapId, cmd.objectId());
        List<Wall> objectWalls = walls.findByObjectIdOrderByCreatedAt(object.getId());
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.objectRemoved(mapId, object.getId(), playersSee(object)));
        events.addAll(fog.wallsRemoved(mapId, objectWalls));
        walls.deleteAll(objectWalls);
        objects.delete(object);
        events.addAll(tags.othersChanged(mapId, object.getId(), object.getStairs(), Stairs.NONE));
        undo.keep(cmd.undoId(), actor, sessionId, mapId, kept -> {
            kept.objects.add(object);
            kept.walls.addAll(objectWalls);
        });
        if (object.affectsVision() || !objectWalls.isEmpty()) {
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    /** Whether the players see the object as it is now. */
    private boolean playersSee(MapObject object) {
        return fog.context(object.getMapId()).objectVisible(MapObjectDto.from(object));
    }

    /** The object on the map; 400 without an id, 404 when there is none. */
    private MapObject object(UUID mapId, UUID objectId) {
        return requireOnMap(objects, objectId, mapId, "Object");
    }
}
