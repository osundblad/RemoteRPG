package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.VttImported;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.databind.json.JsonMapper;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Imports a Universal VTT file ({@code .dd2vtt}, as Dungeondraft and others export maps) onto a map: its picture, scaled
 * so its squares are the board's, the board's size, its walls, doors and windows, its obstacles, as locked objects that
 * block the view, and its lights, as objects that shine.
 */
@Service
public class VttImportService {

    /**
     * What to do with the file: whether its obstacles come too, whether the map's own walls, and its objects that are
     * nothing but obstacles, stay, the walls' color ({@code #rrggbb}; null for the default look), whether its lights
     * come too, and the map is as dark as the file says, whether the lights that are nothing else stay then, and whether
     * the map's floors stay, which would cover the picture; those that go are kept under {@code undoId} for the GM to put
     * back (null: they are not).
     */
    public record Options(boolean obstacles, boolean keepWalls, String color, boolean lights, boolean keepLights,
                          boolean keepFloors, UUID undoId) {

        /** With the floors the map has. */
        public Options(boolean obstacles, boolean keepWalls, String color, boolean lights, boolean keepLights) {
            this(obstacles, keepWalls, color, lights, keepLights, true, null);
        }

        /** With the lights, in place of the map's own. */
        public Options(boolean obstacles, boolean keepWalls, String color) {
            this(obstacles, keepWalls, color, true, false);
        }
    }

    /** What was imported, and the events that tell everybody. */
    public record Result(List<BoardEvent> events, VttImported imported) {
    }

    private final BoardAccess access;
    private final ImageService images;
    private final WallRepository walls;
    private final MapObjectRepository objects;
    private final MapFloorRepository floors;
    private final LightChanges lightChanges;
    private final FogService fog;
    /** The floors deleted, for the GM to put back. */
    private final UndoStash undo;
    private final JsonMapper json;
    private final MapService maps;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;
    /** How many lights the map takes. */
    private final MapRoom mapRoom;

    public VttImportService(BoardAccess access, ImageService images, WallRepository walls,
                            MapObjectRepository objects, MapFloorRepository floors, FogService fog,
                            LightChanges lightChanges, UndoStash undo, JsonMapper json, MapService maps,
                            Limits limits, MapRoom mapRoom) {
        this.limits = limits;
        this.mapRoom = mapRoom;
        this.maps = maps;
        this.objects = objects;
        this.floors = floors;
        this.undo = undo;
        this.lightChanges = lightChanges;
        this.access = access;
        this.images = images;
        this.walls = walls;
        this.fog = fog;
        this.json = json;
    }

    /**
     * GM only: a new map made of the file, hidden from the players as every new map is, and named after the file. All
     * or nothing: a file it cannot take, or a campaign with as many maps as it can have, leaves no map behind. The
     * events start with the new map's.
     */
    @Transactional
    public @NonNull NewMap importNewMap(ParticipantPrincipal actor, UUID sessionId, String filename, InputStream in,
                                        Options options) {
        BoardEvent added = maps.addMap(actor, sessionId, new AddMapCommand(mapName(filename)));
        Result result = importMap(actor, sessionId, added.mapId(), filename, in,
                new Options(options.obstacles(), false, options.color(), options.lights(), false, true, null));
        List<BoardEvent> events = new ArrayList<>(List.of(added));
        events.addAll(result.events());
        return new NewMap(added.mapId(), new Result(events, result.imported()));
    }

    /** A map made of a file: its id, and what the import added. */
    public record NewMap(UUID mapId, Result result) {
    }

    /**
     * The name of a map made of a file: the file's name without its extension, cut to what a map's name may hold; null
     * (the next "Map n") for a name with nothing left.
     */
    static @Nullable String mapName(@Nullable String filename) {
        String name = ImageService.baseName(filename);
        if (name.length() > MapService.MAX_NAME_LENGTH) {
            // Never half a character: a pair of chars that makes one (an emoji) goes whole or not at all.
            int end = MapService.MAX_NAME_LENGTH;
            if (Character.isHighSurrogate(name.charAt(end - 1))) {
                end--;
            }
            name = VisibleText.cleaned(name.substring(0, end));
        }
        return name.isEmpty() ? null : name;
    }

    /**
     * GM only: makes the map what the file holds, all or nothing. Like a new picture, it sets the board's size and
     * starts the fog's exploration over; see {@link FogService#onMapReplaced}. Unless they are kept, the walls on the map
     * go, but for those of objects, and so do its objects that are nothing but obstacles or lights, and its floors. The
     * tokens, other objects, drawings and notes on the map stay as they are.
     */
    @Transactional
    public @NonNull Result importMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId, String filename,
                                     InputStream in, Options options) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (options.color() != null) {
            BoardValidation.requireWallColor(options.color());
        }
        VttFile.Named named = VttFile.read(json, filename, in);
        VttFile file = named.file();
        int columns = squares(file.resolution().size().x());
        int rows = squares(file.resolution().size().y());
        String contentType = ImageService.pictureType(file.image(),
                "The file's picture is not a PNG, JPEG, GIF or WebP image", "The file's picture");
        double scale = scale(file);

        List<Wall> present = walls.findByMapIdOrderByCreatedAt(mapId);
        List<MapObject> presentObjects = objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId);
        List<MapObject> removedObjects = removedObjects(presentObjects, present, options);
        Set<UUID> removedIds = removedObjects.stream().map(MapObject::getId).collect(Collectors.toSet());
        List<Wall> removed = present.stream().filter(wall -> wall.getObjectId() == null ? !options.keepWalls()
                : removedIds.contains(wall.getObjectId())).toList();
        List<Wall> openings = openings(map, file);
        long mostWalls = limits.of(Limit.WALLS_PER_MAP);
        long room = mostWalls - lines(present) + lines(removed) - openings.size();
        int objectRoom = Math.toIntExact(limits.of(Limit.OBJECTS_PER_MAP))
                - (presentObjects.size() - removedObjects.size());
        // The lights go first: obstacles can be walls instead.
        VttWalls.Segments segments = VttWalls.segments(file.resolution().origin(), file.lineOfSight(),
                options.obstacles() ? file.objectsLineOfSight() : List.of(), room,
                objectRoom - (options.lights() ? VttLights.lamps(file).size() : 0));
        // A map with more walls than are taken now still takes a file that brings none
        if (segments.count() > room && segments.count() + openings.size() > 0) {
            throw Errors.overLimit("The file has too many walls: a map holds at most "
                    + mostWalls
                    + (segments.obstacleWalls() == 0 ? "" : ". Importing it without its obstacles may help"));
        }

        long lightRoom = options.lights() ? mapRoom.lightRoom(mapId, removedObjects) : 0;
        FogContext before = fog.lockedContext(mapId);
        List<BoardEvent> events = clear(actor, sessionId, mapId, removed, removedObjects, options);
        if (options.lights()) {
            VttLights.setLight(map, file);
        }
        StoredImage image = images.save(new StoredImage(sessionId, ImageService.nameFromFilename(named.name()),
                ImageType.BACKGROUND, contentType), file.image());
        map.becomePicture(image.getId(), scale, columns * SQUARE, rows * SQUARE);
        events.add(BoardEvent.mapUpdated(MapDto.from(map)));

        Added added = added(map, file, segments, openings, presentObjects, objectRoom, lightRoom, options);
        List<MapObject> lights = added.lights();
        objects.saveAll(added.objects()).forEach(object ->
                events.add(BoardEvent.objectAdded(mapId, MapObjectDto.from(object))));
        String color = options.color() == null ? null : options.color().toLowerCase(Locale.ROOT);
        for (Wall wall : added.walls()) {
            wall.setColor(color);
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(walls.save(wall))));
        }
        fog.onMapReplaced(map, before);
        lightChanges.changed(mapId);
        return new Result(events, new VttImported(segments.walls().size(), segments.obstacles().size(),
                count(openings, WallKind.DOOR), count(openings, WallKind.WINDOW), lights.size(),
                options.lights() ? VttLights.lamps(file).size() - lights.size() : 0));
    }

    /**
     * Takes off the map what the import takes the place of: the walls and objects given, and its floors unless kept
     * (which the GM may put back with the import's undo); the events that say so.
     */
    private List<BoardEvent> clear(ParticipantPrincipal actor, UUID sessionId, UUID mapId, List<Wall> removed,
                                   List<MapObject> removedObjects, Options options) {
        FogContext known = fog.context(mapId);
        List<BoardEvent> events = new ArrayList<>(fog.wallsRemoved(mapId, removed));
        walls.deleteAll(removed);
        for (MapObject object : removedObjects) {
            objects.delete(object);
            events.add(BoardEvent.objectRemoved(mapId, object.getId(),
                    known.objectVisible(MapObjectDto.from(object))));
        }
        if (!options.keepFloors()) {
            List<MapFloor> removedFloors = floors.findByMapIdStacked(mapId);
            floors.deleteAll(removedFloors);
            removedFloors.forEach(floor -> events.add(BoardEvent.floorRemoved(mapId, floor.getId(),
                    known.floorVisible(FloorDto.from(floor)))));
            if (!removedFloors.isEmpty()) {
                undo.keep(options.undoId(), actor, sessionId, mapId, kept -> kept.floors.addAll(removedFloors));
            }
        }
        return events;
    }

    /** How many straight lines the walls are made of, as the map's limit counts them. */
    private static long lines(List<Wall> walls) {
        return walls.stream().mapToLong(Wall::lineCount).sum();
    }

    /** What an import adds to the map, not saved yet: walls (an obstacle's with it), and objects, lights among them. */
    private record Added(List<Wall> walls, List<MapObject> objects, List<MapObject> lights) {
    }

    /**
     * The walls, obstacles, openings and lights of the file on the map: obstacles and lights stacked above the
     * objects there are, and the lights only as many as the map has room for.
     */
    private static @NonNull Added added(GameMap map, VttFile file, VttWalls.Segments segments, List<Wall> openings,
                                        List<MapObject> presentObjects, int objectRoom, long lightRoom,
                                        Options options) {
        List<MapObject> addedObjects = new ArrayList<>();
        List<Wall> added = new ArrayList<>();
        segments.walls().forEach(segment -> added.add(wall(map, segment, WallKind.WALL)));
        int top = presentObjects.stream().mapToInt(MapObject::getStackOrder).max().orElse(0);
        for (VttObstacles.Obstacle obstacle : segments.obstacles()) {
            MapObject object = VttObstacles.object(map, obstacle, ++top);
            addedObjects.add(object);
            if (obstacle.shape() == null) {
                obstacle.segments().forEach(segment -> {
                    Wall wall = wall(map, segment, WallKind.WALL);
                    wall.setObjectId(object.getId());
                    added.add(wall);
                });
            }
        }
        added.addAll(openings);
        List<MapObject> lights = !options.lights() ? List.of() : VttLights.objects(map, file, top + 1).stream()
                .limit(Math.clamp((long) objectRoom - addedObjects.size(), 0, lightRoom)).toList();
        addedObjects.addAll(lights);
        return new Added(added, addedObjects, lights);
    }

    /** The objects the import takes the place of: those that are nothing but obstacles or lights, unless kept. */
    private static @NonNull List<MapObject> removedObjects(List<MapObject> objects, List<Wall> walls, Options options) {
        Set<UUID> withWalls = walls.stream().map(Wall::getObjectId).filter(Objects::nonNull)
                .collect(Collectors.toSet());
        // Stairs are more than an obstacle or a light, whatever else they look like: the GM gave them a tag
        return objects.stream().filter(object -> object.getStairs().goNowhere()
                && (!options.keepWalls() && VttObstacles.isOnlyObstacle(object, withWalls.contains(object.getId()))
                        || options.lights() && !options.keepLights() && VttLights.isOnlyLight(object))).toList();
    }

    /** A side of the map in whole squares, a part of one counting as one. */
    private int squares(double size) {
        long most = limits.of(Limit.MAP_SQUARES);
        if (!(size > 0) || Math.ceil(size) > most) {
            throw Errors.overLimit("The file's map is not 1 to " + most + " squares wide and high");
        }
        return (int) Math.ceil(size);
    }

    /**
     * How large the picture is drawn for its squares to be the board's. Worked out from the picture's own width, so one
     * made smaller after it was exported fits too; from what the file says about it when that cannot be read.
     */
    private static double scale(VttFile file) {
        int[] size = ImageService.dimensions(file.image());
        Double pixelsPerSquare = size == null ? file.resolution().pixelsPerSquare()
                : Double.valueOf(size[0] / file.resolution().size().x());
        if (pixelsPerSquare == null || !(pixelsPerSquare > 0)) {
            throw Errors.badRequest("The file does not say how many pixels a square is");
        }
        double scale = Math.round(SQUARE / pixelsPerSquare * 10_000) / 10_000.0; // 0.01% steps, as set by hand
        if (scale < MapService.MIN_IMAGE_SCALE || scale > MapService.MAX_IMAGE_SCALE) {
            throw Errors.badRequest("The file's picture has too many or too few pixels per square");
        }
        return scale;
    }

    /** The file's doors and windows. One that is too short to be a wall, or has not two ends, is left out. */
    private static List<Wall> openings(GameMap map, VttFile file) {
        List<Wall> openings = new ArrayList<>();
        for (VttFile.Portal portal : file.portals() == null ? List.<VttFile.Portal>of() : file.portals()) {
            if (portal == null || portal.bounds() == null || portal.bounds().size() != 2) {
                continue;
            }
            double[] a = VttWalls.toBoard(file.resolution().origin(), portal.bounds().getFirst());
            double[] b = VttWalls.toBoard(file.resolution().origin(), portal.bounds().getLast());
            if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1) {
                continue;
            }
            // One the view passes is a window, and an open one, as a closed window blocks the view here.
            boolean window = Boolean.FALSE.equals(portal.closed());
            Wall opening = wall(map, new Segment(a[0], a[1], b[0], b[1]), window ? WallKind.WINDOW : WallKind.DOOR);
            opening.setDoorOpen(window);
            openings.add(opening);
        }
        return openings;
    }

    private static int count(List<Wall> walls, WallKind kind) {
        return (int) walls.stream().filter(wall -> wall.getKind() == kind).count();
    }

    private static @NonNull Wall wall(GameMap map, Segment segment, WallKind kind) {
        return new Wall(map.getSessionId(), map.getId(), segment.x1(), segment.y1(), segment.x2(), segment.y2(), kind);
    }
}
