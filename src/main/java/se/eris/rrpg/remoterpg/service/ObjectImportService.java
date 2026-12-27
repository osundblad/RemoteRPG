package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.ObjectFrame;
import se.eris.rrpg.remoterpg.domain.Stairs;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.zip.ZipException;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Imports an objects archive, as the object generator page makes them (see USAGE.md), onto a map: {@value #OBJECTS_FILE}
 * describes the objects, and the images they use are files beside it. Each object is placed hidden, on top of the
 * others, laid out in rows around the point given (the GM's view); its images go into the campaign's image library as
 * object images, in a folder named after the archive.
 */
@Service
public class ObjectImportService {

    /** The description of the objects inside the archive. */
    public static final String OBJECTS_FILE = "objects.json";
    /** The {@code format} of {@value #OBJECTS_FILE}. */
    public static final String FORMAT = "rrpg-objects";
    static final int MAX_OBJECTS = 200;
    /** The widest row of imported objects, in squares, before the next row starts. */
    private static final double ROW_SQUARES = 12;
    /** Space between imported objects, in squares. */
    private static final double GAP_SQUARES = 0.5;

    /**
     * One object of {@value #OBJECTS_FILE}; only the name and size are required. {@code image} and
     * {@code overheadImage} (the picture drawn over the tokens) are paths of files in the archive. {@code walls} are
     * map walls that belong to the object, such as a house's walls, door and windows. {@code stairs} are the tags of a
     * flight of stairs.
     */
    public record ObjectEntry(String name, String description, Double width, Double height, Boolean round,
                              String color, Double opacity, Boolean blocksVision, Integer visionLimit, String image,
                              String overheadImage, List<ObjectWall> walls, Light light, Stairs stairs) {
    }

    /**
     * A wall of an object: from ({@code x1}, {@code y1}) to ({@code x2}, {@code y2}) in squares from the object's
     * center, right and down, within the object. {@code open} is for a door or window: whether it starts open.
     * {@code color} ({@code #rrggbb}), {@code thickness} and {@code cap} (its ends) are how it is drawn; without them,
     * in the default color, thin and with round ends, as an archive made before they were there.
     */
    public record ObjectWall(Double x1, Double y1, Double x2, Double y2, WallKind kind, Boolean open, String color,
                             WallThickness thickness, WallCap cap) {
    }

    /** The whole of {@value #OBJECTS_FILE}. */
    public record ObjectsFile(String format, Integer version, List<ObjectEntry> objects) {
    }

    private final GameMapRepository maps;
    private final MapObjectRepository objects;
    private final ImageService images;
    private final WallRepository walls;
    private final FogService fog;
    private final JsonMapper json;
    private final MapRoom room;
    private final StairsTags tags;

    public ObjectImportService(GameMapRepository maps, MapObjectRepository objects, ImageService images,
                               WallRepository walls, FogService fog, JsonMapper json, MapRoom room,
                               StairsTags tags) {
        this.tags = tags;
        this.maps = maps;
        this.room = room;
        this.objects = objects;
        this.images = images;
        this.walls = walls;
        this.fog = fog;
        this.json = json;
    }

    /**
     * GM only: adds the archive's objects to the map, all or none: around ({@code x}, {@code y}) in board pixels, or
     * with ({@code x}, {@code y}) as the top left corner of the block ({@code fromCorner}, for the map's objects
     * placement area). {@code archiveName} names the image folder. Returns an "object added" event per object, for
     * everybody, and a "wall added" event per wall of the objects, which belong to them.
     */
    @Transactional
    public List<BoardEvent> importObjects(ParticipantPrincipal actor, UUID sessionId, UUID mapId, String archiveName,
                                          InputStream in, double x, double y, boolean fromCorner) {
        Authorization.requireGm(actor, sessionId);
        if (mapId == null || maps.findByIdAndSessionId(mapId, sessionId).filter(map -> !map.isTravel()).isEmpty()) {
            throw Errors.notFound("Map not found");
        }
        BoardValidation.requireCoordinate(x);
        BoardValidation.requireCoordinate(y);
        Archive archive = readArchive(in);
        room.requireObjectRoom(mapId, archive.entries().size());
        room.requireWallRoom(mapId, archive.entries().stream()
                .mapToLong(o -> o.walls() == null ? 0 : o.walls().size()).sum());
        String folder = ImageService.folder("Objects/" + archiveBase(archiveName));
        return place(sessionId, mapId, folder, archive, x, y, fromCorner);
    }

    /** An objects archive as read: the objects {@value #OBJECTS_FILE} lists, and every file in it by its path. */
    private record Archive(List<ObjectEntry> entries, Map<String, byte[]> files) {
    }

    /** Reads the archive, refusing one without a list of objects in {@value #OBJECTS_FILE}, or with too many. */
    private @NonNull Archive readArchive(InputStream in) {
        Map<String, byte[]> files = read(in);
        byte[] description = files.get(OBJECTS_FILE);
        if (description == null) {
            throw Errors.badRequest("The archive has no " + OBJECTS_FILE + ": it is not an objects archive");
        }
        ObjectsFile file;
        try {
            file = json.readValue(description, ObjectsFile.class);
        } catch (JacksonException e) {
            throw Errors.badRequest(OBJECTS_FILE + " is not valid: " + e.getOriginalMessage());
        }
        if (!FORMAT.equals(file.format()) || file.objects() == null || file.objects().isEmpty()) {
            throw Errors.badRequest(OBJECTS_FILE + " lists no objects");
        }
        if (file.objects().size() > MAX_OBJECTS) {
            throw Errors.badRequest("An archive holds at most " + MAX_OBJECTS + " objects");
        }
        if (file.objects().stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest(OBJECTS_FILE + " has an empty object");
        }
        return new Archive(file.objects(), files);
    }

    /**
     * Places the archive's objects on the map, on top of the others and laid out as {@link #layOut} does, with their
     * walls, and stores their pictures in {@code folder}. Every object and wall is checked before any picture is
     * stored, so an archive refused stores nothing.
     */
    private List<BoardEvent> place(UUID sessionId, UUID mapId, String folder, Archive archive, double x, double y,
                                   boolean fromCorner) {
        List<ObjectEntry> entries = archive.entries();
        List<MapObject> placed = new ArrayList<>();
        int stackOrder = objects.maxStackOrder(mapId);
        for (ObjectEntry entry : entries) {
            placed.add(object(sessionId, mapId, entry, ++stackOrder));
        }
        room.requireLightRoom(mapId, (int) placed.stream().filter(o -> o.getLight() != null).count(),
                (int) placed.stream().filter(MapObject::isDarkness).count());
        layOut(placed, x, y, fromCorner);
        List<Wall> objectWalls = new ArrayList<>();
        for (int i = 0; i < placed.size(); i++) {
            objectWalls.addAll(wallsOf(placed.get(i), entries.get(i)));
        }
        Map<String, UUID> stored = new HashMap<>();
        for (int i = 0; i < placed.size(); i++) {
            MapObject object = placed.get(i);
            ObjectEntry entry = entries.get(i);
            if (entry.image() != null && !entry.image().isBlank()) {
                object.setImageId(stored.computeIfAbsent(entry.image(),
                        path -> storeImage(sessionId, folder, path, archive.files().get(path))));
            }
            if (entry.overheadImage() != null && !entry.overheadImage().isBlank()) {
                object.setOverheadImageId(stored.computeIfAbsent(entry.overheadImage(),
                        path -> storeImage(sessionId, folder, path, archive.files().get(path))));
            }
        }
        List<BoardEvent> events = new ArrayList<>();
        boolean affectsVision = false;
        List<BoardEvent> othersChanged = new ArrayList<>();
        for (MapObject object : placed) {
            // One after another, so that of three flights with the same tag in one archive the last comes without it
            StairsTags.Fitting fitting = tags.fitting(mapId, object.getId(), object.getStairs());
            object.setStairs(fitting.stairs());
            objects.save(object);
            affectsVision |= object.affectsVision();
            events.add(BoardEvent.objectAdded(mapId, MapObjectDto.from(object), fitting.takenTags()));
            othersChanged.addAll(tags.othersChanged(mapId, object.getId(), Stairs.NONE, object.getStairs()));
        }
        events.addAll(othersChanged);
        for (Wall wall : walls.saveAll(objectWalls)) {
            affectsVision = true;
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(wall)));
        }
        if (affectsVision) {
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    /** The object as described, checked by the same rules as one the GM adds or edits on the board. */
    private static MapObject object(UUID sessionId, UUID mapId, ObjectEntry entry, int stackOrder) {
        String name = BoardValidation.objectName(entry.name());
        if (entry.width() == null) {
            throw Errors.badRequest("Object \"" + name + "\" has no width");
        }
        boolean round = Boolean.TRUE.equals(entry.round());
        double width = BoardValidation.objectSize(entry.width());
        double height = round ? width : BoardValidation.objectSize(entry.height() == null ? width : entry.height());
        MapObject object = new MapObject(sessionId, mapId, name, null, 0, 0, width, height, stackOrder);
        object.setRound(round);
        if (entry.color() != null) {
            BoardValidation.requireColor(entry.color());
            object.setColor(entry.color().toLowerCase(Locale.ROOT));
        }
        if (entry.description() != null) {
            object.setDescription(BoardValidation.description(entry.description()));
        }
        if (entry.opacity() != null) {
            object.setOpacity(BoardValidation.opacity(entry.opacity()));
        }
        object.setBlocksVision(Boolean.TRUE.equals(entry.blocksVision()));
        object.setVisionLimit(BoardValidation.visionLimit(entry.visionLimit()));
        object.setLight(object.isDarkness() ? null : BoardValidation.objectLight(entry.light()));
        object.setStairs(StairsTags.checked(entry.stairs()));
        return object;
    }

    /** The walls of the entry, on the object where it was placed, belonging to it. */
    private static List<Wall> wallsOf(MapObject object, ObjectEntry entry) {
        if (entry.walls() == null) {
            return List.of();
        }
        if (entry.walls().size() > BoardValidation.MAX_WALLS_PER_COMMAND) {
            throw Errors.badRequest("Object \"" + object.getName() + "\" has more than "
                    + BoardValidation.MAX_WALLS_PER_COMMAND + " walls");
        }
        ObjectFrame frame = ObjectFrame.of(object);
        List<Wall> result = new ArrayList<>();
        for (ObjectWall entryWall : entry.walls()) {
            if (entryWall == null || entryWall.kind() == null) {
                throw Errors.badRequest("A wall of object \"" + object.getName() + "\" has no kind");
            }
            double[] start = frame.toBoard(across(object, entryWall.x1(), object.getWidth()),
                    across(object, entryWall.y1(), object.getHeight()));
            double[] end = frame.toBoard(across(object, entryWall.x2(), object.getWidth()),
                    across(object, entryWall.y2(), object.getHeight()));
            if (Math.hypot(end[0] - start[0], end[1] - start[1]) < 1) {
                throw Errors.badRequest("A wall of object \"" + object.getName() + "\" is too short");
            }
            Wall wall = new Wall(object.getSessionId(), object.getMapId(), BoardValidation.round(start[0]),
                    BoardValidation.round(start[1]), BoardValidation.round(end[0]), BoardValidation.round(end[1]),
                    entryWall.kind());
            wall.setDoorOpen(Boolean.TRUE.equals(entryWall.open())
                    && entryWall.kind().isDoorOrWindow());
            wall.setColor(entryWall.color() == null ? null
                    : BoardValidation.wallColor(entryWall.color(), "Wall color of object \"" + object.getName() + "\""));
            wall.setThickness(entryWall.thickness() == null ? WallThickness.THIN : entryWall.thickness());
            wall.setCap(entryWall.cap() == null ? WallCap.ROUND : entryWall.cap());
            wall.setObjectId(object.getId());
            result.add(wall);
        }
        return result;
    }

    /**
     * A wall coordinate in squares from the object's center, as a fraction of its {@code size} (in squares); it must
     * lie within the object.
     */
    private static double across(MapObject object, Double squares, double size) {
        if (squares == null || !Double.isFinite(squares) || Math.abs(squares) > size / 2 + 1e-6) {
            throw Errors.badRequest("A wall of object \"" + object.getName() + "\" lies outside it");
        }
        return squares / size;
    }

    private UUID storeImage(UUID sessionId, String folder, String path, byte[] data) {
        if (data == null) {
            throw Errors.badRequest("The archive has no image \"" + path + "\"");
        }
        String contentType = ImageService.pictureType(data,
                "\"" + path + "\" is not a PNG, JPEG, GIF or WebP image", "\"" + path + "\"");
        StoredImage image = new StoredImage(sessionId, ImageService.nameFromFilename(path), ImageType.OBJECT,
                contentType);
        image.setFolder(folder);
        return images.save(image, data).getId();
    }

    /**
     * Places the objects in rows of at most {@value #ROW_SQUARES} squares, left to right with a little space between
     * them: the whole block centered on ({@code x}, {@code y}), or with its rows starting at ({@code x}, {@code y}), the
     * block's top left corner ({@code fromCorner}). The object generator page reckons how large the block is the same
     * way, to find room for it (blockSize in placement-areas.ts).
     */
    static void layOut(List<MapObject> placed, double x, double y, boolean fromCorner) {
        List<List<MapObject>> rows = new ArrayList<>();
        List<MapObject> row = new ArrayList<>();
        double rowWidth = 0;
        for (MapObject object : placed) {
            if (!row.isEmpty() && rowWidth + GAP_SQUARES + object.getWidth() > ROW_SQUARES) {
                rows.add(row);
                row = new ArrayList<>();
                rowWidth = 0;
            }
            rowWidth += (row.isEmpty() ? 0 : GAP_SQUARES) + object.getWidth();
            row.add(object);
        }
        rows.add(row);
        double totalHeight = rows.stream().mapToDouble(ObjectImportService::rowHeight).sum() + GAP_SQUARES * (rows.size() - 1);
        double top = y / SQUARE - (fromCorner ? 0 : totalHeight / 2);
        for (List<MapObject> r : rows) {
            double width = r.stream().mapToDouble(MapObject::getWidth).sum() + GAP_SQUARES * (r.size() - 1);
            double left = x / SQUARE - (fromCorner ? 0 : width / 2);
            double height = rowHeight(r);
            for (MapObject object : r) {
                // Kept on the board: objects laid out round a spot near its edge may otherwise reach past it.
                object.setX(BoardValidation.onBoard(Math.round((left + object.getWidth() / 2) * SQUARE * 100) / 100.0));
                object.setY(BoardValidation.onBoard(Math.round((top + height / 2) * SQUARE * 100) / 100.0));
                left += object.getWidth() + GAP_SQUARES;
            }
            top += height + GAP_SQUARES;
        }
    }

    /** The height of a row of {@link #layOut}: that of its tallest object. */
    private static double rowHeight(List<MapObject> row) {
        return row.stream().mapToDouble(MapObject::getHeight).max().orElse(0);
    }

    /** "Forest.objects.zip" → "Forest"; "objects" when there is no name. */
    private static String archiveBase(@Nullable String archiveName) {
        String base = archiveName == null ? "" : archiveName.substring(archiveName.lastIndexOf('/') + 1).strip();
        String lower = base.toLowerCase(Locale.ROOT);
        for (String suffix : List.of(".objects.zip", ".zip")) {
            if (lower.endsWith(suffix)) {
                base = base.substring(0, base.length() - suffix.length()).strip();
                break;
            }
        }
        return base.isEmpty() ? "objects" : base;
    }

    /** Every file in the archive by its path, within the limits of the other archive imports. */
    private static Map<String, byte[]> read(InputStream in) {
        Map<String, byte[]> files = new HashMap<>();
        try {
            Zips.forEachFile(Zips.open(in), Zips.Limits.ARCHIVE, _ -> true, files::put);
        } catch (ZipException e) {
            throw Errors.badRequest("The file is not a valid ZIP archive");
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("The archive has file names that are not UTF-8");
        } catch (IOException e) {
            throw Errors.badRequest("Could not read the archive");
        }
        if (files.isEmpty()) {
            throw Errors.badRequest("The file is not a valid ZIP archive");
        }
        return files;
    }
}
