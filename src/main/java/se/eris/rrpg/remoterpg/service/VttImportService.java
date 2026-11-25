package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.VttImported;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.databind.json.JsonMapper;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Imports a Universal VTT file ({@code .dd2vtt}, as Dungeondraft and others export maps) onto a map: its picture, scaled
 * so its squares are the board's, the board's size, its walls, doors and windows, and its lights, as objects that shine.
 */
@Service
public class VttImportService {

    /**
     * What to do with the file: whether obstacles become walls too, whether the map's own walls stay, the walls' color
     * ({@code #rrggbb}; null for the default look), whether its lights come too, and the map is as dark as the file says,
     * and whether the lights that are nothing else stay then.
     */
    public record Options(boolean obstacles, boolean keepWalls, String color, boolean lights, boolean keepLights) {

        /** With the lights, in place of the map's own. */
        public Options(boolean obstacles, boolean keepWalls, String color) {
            this(obstacles, keepWalls, color, true, false);
        }
    }

    /** What was imported, and the events that tell everybody. */
    public record Result(List<BoardEvent> events, VttImported imported) {
    }

    private final BoardAccess access;
    private final StoredImageRepository images;
    private final WallRepository walls;
    private final MapObjectRepository objects;
    private final LightChanges lightChanges;
    private final FogService fog;
    private final JsonMapper json;

    public VttImportService(BoardAccess access, StoredImageRepository images, WallRepository walls,
                            MapObjectRepository objects, FogService fog, LightChanges lightChanges, JsonMapper json) {
        this.objects = objects;
        this.lightChanges = lightChanges;
        this.access = access;
        this.images = images;
        this.walls = walls;
        this.fog = fog;
        this.json = json;
    }

    /**
     * GM only: makes the map what the file holds, all or nothing. Like a new picture, it sets the board's size and
     * starts the fog's exploration over; see {@link FogService#onMapReplaced}. Unless they are kept, the walls on the map
     * go, but for those of objects, and so do its lights that are nothing else. The tokens, other objects, drawings and
     * notes on the map stay as they are.
     */
    @Transactional
    public Result importMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId, String filename, InputStream in,
                            Options options) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (options.color() != null) {
            BoardValidation.requireWallColor(options.color());
        }
        VttFile.Named named = VttFile.read(json, filename, in);
        VttFile file = named.file();
        int columns = squares(file.resolution().size().x());
        int rows = squares(file.resolution().size().y());
        String contentType = ImageService.detectContentType(file.image());
        if (contentType == null) {
            throw Errors.badRequest("The file's picture is not a PNG, JPEG, GIF or WebP image");
        }
        ImageService.requireSize(file.image(), "The file's picture");
        double scale = scale(file);

        List<Wall> present = walls.findByMapIdOrderByCreatedAt(mapId);
        List<Wall> removed = options.keepWalls() ? List.of()
                : present.stream().filter(wall -> wall.getObjectId() == null).toList();
        List<Wall> openings = openings(map, file);
        long room = BoardValidation.MAX_WALLS_PER_MAP - (present.size() - removed.size()) - openings.size();
        VttWalls.Segments segments = VttWalls.segments(file.resolution().origin(), file.lineOfSight(),
                options.obstacles() ? file.objectsLineOfSight() : List.of(), room);
        if (segments.count() > room) {
            throw Errors.badRequest("The file has too many walls: a map holds at most "
                    + BoardValidation.MAX_WALLS_PER_MAP
                    + (segments.obstacles().isEmpty() ? "" : ". Importing it without its obstacles may help"));
        }

        FogContext before = fog.lockedContext(mapId);
        List<BoardEvent> events = new ArrayList<>();
        for (Wall wall : removed) {
            walls.delete(wall);
            events.add(BoardEvent.wallRemoved(mapId, wall.getId()));
        }
        if (options.lights()) {
            VttLights.setLight(map, file);
        }
        StoredImage image = images.save(new StoredImage(sessionId, ImageService.nameFromFilename(named.name()),
                ImageType.BACKGROUND, contentType, file.image()));
        MapService.becomePicture(map, image.getId(), scale, columns * SQUARE, rows * SQUARE);
        events.add(BoardEvent.mapUpdated(MapDto.from(map)));

        List<Wall> added = new ArrayList<>();
        segments.walls().forEach(segment -> added.add(wall(map, segment, WallKind.WALL)));
        segments.obstacles().forEach(segment -> added.add(wall(map, segment, WallKind.WALL)));
        added.addAll(openings);
        String color = options.color() == null ? null : options.color().toLowerCase(Locale.ROOT);
        for (Wall wall : added) {
            wall.setColor(color);
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(walls.save(wall))));
        }
        int lights = options.lights() ? importLights(map, file, options.keepLights(), events) : 0;
        fog.onMapReplaced(map, before);
        lightChanges.changed(mapId);
        return new Result(events, new VttImported(segments.walls().size(), segments.obstacles().size(),
                count(openings, WallKind.DOOR), count(openings, WallKind.WINDOW), lights,
                options.lights() ? VttLights.lamps(file).size() - lights : 0));
    }

    /** Puts the file's lights on the map, as many as it holds, and tells how many that were. */
    private int importLights(GameMap map, VttFile file, boolean keep, List<BoardEvent> events) {
        List<MapObject> present = objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(map.getId());
        List<MapObject> removed = keep ? List.of() : present.stream().filter(VttLights::isOnlyLight).toList();
        for (MapObject light : removed) {
            objects.delete(light);
            events.add(BoardEvent.objectRemoved(map.getId(), light.getId()));
        }
        int room = BoardValidation.MAX_OBJECTS_PER_MAP - (present.size() - removed.size());
        int top = present.stream().mapToInt(MapObject::getStackOrder).max().orElse(0);
        List<MapObject> added = VttLights.objects(map, file, top + 1).stream().limit(Math.max(0, room)).toList();
        objects.saveAll(added).forEach(light ->
                events.add(BoardEvent.objectAdded(map.getId(), MapObjectDto.from(light))));
        return added.size();
    }

    /** A side of the map in whole squares, a part of one counting as one. */
    private static int squares(double size) {
        if (!(size > 0) || Math.ceil(size) > MapService.MAX_SQUARES) {
            throw Errors.badRequest("The file's map is not 1 to " + MapService.MAX_SQUARES + " squares wide and high");
        }
        return (int) Math.ceil(size);
    }

    /**
     * How large the picture is drawn for its squares to be the board's. Worked out from the picture's own width, so one
     * made smaller after it was exported fits too; from what the file says about it when that cannot be read (WebP).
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

    private static Wall wall(GameMap map, Segment segment, WallKind kind) {
        return new Wall(map.getSessionId(), map.getId(), segment.x1(), segment.y1(), segment.x2(), segment.y2(), kind);
    }
}
