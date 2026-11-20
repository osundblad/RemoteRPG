package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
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
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;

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
     * {@code overheadImage} (the picture drawn over the tokens) are paths of files in the archive.
     */
    public record ObjectEntry(String name, String description, Double width, Double height, Boolean round,
                              String color, Double opacity, Boolean blocksVision, Integer visionLimit, String image,
                              String overheadImage) {
    }

    /** The whole of {@value #OBJECTS_FILE}. */
    public record ObjectsFile(String format, Integer version, List<ObjectEntry> objects) {
    }

    private final GameMapRepository maps;
    private final MapObjectRepository objects;
    private final StoredImageRepository images;
    private final FogService fog;
    private final JsonMapper json;

    public ObjectImportService(GameMapRepository maps, MapObjectRepository objects, StoredImageRepository images,
                               FogService fog, JsonMapper json) {
        this.maps = maps;
        this.objects = objects;
        this.images = images;
        this.fog = fog;
        this.json = json;
    }

    /** As {@link #importObjects(ParticipantPrincipal, UUID, UUID, String, InputStream, double, double, boolean)}, centred. */
    public List<BoardEvent> importObjects(ParticipantPrincipal actor, UUID sessionId, UUID mapId, String archiveName,
                                          InputStream in, double x, double y) {
        return importObjects(actor, sessionId, mapId, archiveName, in, x, y, false);
    }

    /**
     * GM only: adds the archive's objects to the map, all or none: around ({@code x}, {@code y}) in board pixels, or
     * with ({@code x}, {@code y}) as the top left corner of the block ({@code fromCorner}, for the map's objects
     * placement area). {@code archiveName} names the image folder. Returns an "object added" event per object, for
     * everybody.
     */
    @Transactional
    public List<BoardEvent> importObjects(ParticipantPrincipal actor, UUID sessionId, UUID mapId, String archiveName,
                                          InputStream in, double x, double y, boolean fromCorner) {
        Authorization.requireGm(actor, sessionId);
        if (mapId == null || maps.findByIdAndSessionId(mapId, sessionId).isEmpty()) {
            throw Errors.notFound("Map not found");
        }
        BoardValidation.requireCoordinate(x);
        BoardValidation.requireCoordinate(y);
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
        if (objects.countByMapId(mapId) + file.objects().size() > BoardValidation.MAX_OBJECTS_PER_MAP) {
            throw Errors.badRequest("Too many objects");
        }

        String folder = ImageService.folder("Objects/" + archiveBase(archiveName));
        Map<String, UUID> stored = new HashMap<>();
        List<MapObject> placed = new ArrayList<>();
        int stackOrder = objects.maxStackOrder(mapId);
        for (ObjectEntry entry : file.objects()) {
            MapObject object = object(sessionId, mapId, entry, ++stackOrder);
            if (entry.image() != null && !entry.image().isBlank()) {
                object.setImageId(stored.computeIfAbsent(entry.image(),
                        path -> storeImage(sessionId, folder, path, files.get(path))));
            }
            if (entry.overheadImage() != null && !entry.overheadImage().isBlank()) {
                object.setOverheadImageId(stored.computeIfAbsent(entry.overheadImage(),
                        path -> storeImage(sessionId, folder, path, files.get(path))));
            }
            placed.add(object);
        }
        layOut(placed, x, y, fromCorner);
        List<BoardEvent> events = new ArrayList<>();
        boolean affectsVision = false;
        for (MapObject object : objects.saveAll(placed)) {
            affectsVision |= object.affectsVision();
            events.add(BoardEvent.objectAdded(mapId, MapObjectDto.from(object)));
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
        return object;
    }

    private UUID storeImage(UUID sessionId, String folder, String path, byte[] data) {
        if (data == null) {
            throw Errors.badRequest("The archive has no image \"" + path + "\"");
        }
        String contentType = ImageService.detectContentType(data);
        if (contentType == null) {
            throw Errors.badRequest("\"" + path + "\" is not a PNG, JPEG, GIF or WebP image");
        }
        StoredImage image = new StoredImage(sessionId, ImageService.nameFromFilename(path), ImageType.OBJECT,
                contentType, data);
        image.setFolder(folder);
        return images.save(image).getId();
    }

    /**
     * Places the objects in rows of at most {@value #ROW_SQUARES} squares, left to right with a little space between
     * them, the whole block centred on ({@code x}, {@code y}).
     */
    static void layOut(List<MapObject> placed, double x, double y) {
        layOut(placed, x, y, false);
    }

    /**
     * Places the objects in rows of at most {@value #ROW_SQUARES} squares, left to right with a little space between
     * them: the whole block centred on ({@code x}, {@code y}), or with its rows starting at ({@code x}, {@code y}), the
     * block's top left corner ({@code fromCorner}).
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
                object.setX(onBoard(Math.round((left + object.getWidth() / 2) * SQUARE * 100) / 100.0));
                object.setY(onBoard(Math.round((top + height / 2) * SQUARE * 100) / 100.0));
                left += object.getWidth() + GAP_SQUARES;
            }
            top += height + GAP_SQUARES;
        }
    }

    /** The coordinate, moved within the range every board position must be in. */
    private static double onBoard(double coordinate) {
        return Math.clamp(coordinate, -BoardValidation.MAX_COORDINATE, BoardValidation.MAX_COORDINATE);
    }

    /** The height of a row of {@link #layOut}: that of its tallest object. */
    private static double rowHeight(List<MapObject> row) {
        return row.stream().mapToDouble(MapObject::getHeight).max().orElse(0);
    }

    /** "Forest.objects.zip" → "Forest"; "objects" when there is no name. */
    static String archiveBase(String archiveName) {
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
        long total = 0;
        try {
            ZipInputStream zip = new ZipInputStream(in);
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                String path = entry.getName().replace('\\', '/');
                if (entry.isDirectory()) {
                    continue;
                }
                if (files.size() >= ArchiveService.MAX_FILES) {
                    throw Errors.badRequest("The archive has more than " + ArchiveService.MAX_FILES + " files");
                }
                byte[] data = ArchiveService.readAtMost(zip, ArchiveService.MAX_IMAGE_BYTES, path);
                total += data.length;
                if (total > ArchiveService.MAX_TOTAL_BYTES) {
                    throw Errors.badRequest("The archive is too large when unpacked");
                }
                files.put(path, data);
            }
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
