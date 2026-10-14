package se.eris.rrpg.remoterpg.service;

import jakarta.persistence.EntityManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.CampaignArchive;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.FogEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.ImageEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.MapEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.NoteEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.StrokeEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.TokenEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.WallEntry;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.fog.SeenWalls;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Exports a campaign as a ZIP archive and imports such an archive as a new campaign. The archive holds a
 * {@value #CAMPAIGN_FILE} ({@link CampaignArchive}) and every image as a file under {@code images/}. Images are
 * stored uncompressed: they are compressed already.
 *
 * <p>An import never merges into an existing campaign. Everything gets new ids, the importing game master becomes
 * the only participant, and every value is checked against the same limits as when it is edited on the board.
 */
@Service
@Transactional
public class ArchiveService {

    static final String CAMPAIGN_FILE = "campaign.json";
    static final long MAX_CAMPAIGN_BYTES = 50L * 1024 * 1024;
    static final long MAX_IMAGE_BYTES = 100L * 1024 * 1024;
    /** Unpacked size of all entries together, so a small archive cannot unpack to fill the memory. */
    static final long MAX_TOTAL_BYTES = 500L * 1024 * 1024;
    static final int MAX_FILES = 2_000;
    /** The fog bitmaps are at most {@code FogGrid.MAX_CELLS} bits; the fields of vision are larger. */
    private static final int MAX_FOG_BITMAP_BYTES = 64 * 1024;
    private static final int MAX_FOG_BYTES = 4 * 1024 * 1024;
    private static final int MAX_SESSION_NAME = 100;
    private static final int MAX_IMAGE_NAME = 100;
    private static final int MAX_TOKEN_LABEL = 50;

    private final SessionService sessionService;
    private final GameSessionRepository sessions;
    private final ParticipantRepository participants;
    private final GameMapRepository maps;
    private final TokenRepository tokens;
    private final WallRepository walls;
    private final StrokeRepository strokes;
    private final NoteRepository notes;
    private final StoredImageRepository images;
    private final FogStateRepository fogStates;
    private final EntityManager entityManager;
    private final JsonMapper json;

    public ArchiveService(SessionService sessionService, GameSessionRepository sessions,
                          ParticipantRepository participants, GameMapRepository maps, TokenRepository tokens,
                          WallRepository walls, StrokeRepository strokes, NoteRepository notes,
                          StoredImageRepository images, FogStateRepository fogStates, EntityManager entityManager,
                          JsonMapper json) {
        this.sessionService = sessionService;
        this.sessions = sessions;
        this.participants = participants;
        this.maps = maps;
        this.tokens = tokens;
        this.walls = walls;
        this.strokes = strokes;
        this.notes = notes;
        this.images = images;
        this.fogStates = fogStates;
        this.entityManager = entityManager;
        this.json = json;
    }

    // ---- export ----

    /** The name of the campaign about to be exported, after checking the actor may export it. */
    @Transactional(readOnly = true)
    public String exportName(ParticipantPrincipal actor, UUID sessionId) {
        Access.requireGm(actor);
        return session(sessionId).getName();
    }

    /** A file name for the archive of a campaign called {@code name}. */
    public static String fileName(String name) {
        String safe = name.replaceAll("[^\\p{L}\\p{N} _-]+", "_").strip();
        return (safe.isEmpty() ? "campaign" : safe) + ".rrpg.zip";
    }

    /** Writes the campaign's archive to {@code out}, which is left open. Available to game masters only. */
    @Transactional(readOnly = true)
    public void export(ParticipantPrincipal actor, UUID sessionId, OutputStream out) throws IOException {
        Access.requireGm(actor);
        GameSession session = session(sessionId);
        List<ImageEntry> imageEntries = images.describeBySessionId(sessionId).stream()
                .map(ArchiveService::imageEntry)
                .toList();
        List<MapEntry> mapEntries = maps.findBySessionIdOrderBySortOrder(sessionId).stream()
                .map(this::mapEntry)
                .toList();
        CampaignArchive archive = new CampaignArchive(CampaignArchive.FORMAT_VERSION, Instant.now(),
                session.getName(), session.isPlayersMoveAnyPc(), session.isPlayersAddTokens(), session.isPlayersDraw(),
                session.getDoorThickness(), session.getCreatedAt(), imageEntries, mapEntries);

        ZipOutputStream zip = new ZipOutputStream(out);
        zip.putNextEntry(new ZipEntry(CAMPAIGN_FILE));
        zip.write(json.writerWithDefaultPrettyPrinter().writeValueAsBytes(archive));
        zip.closeEntry();
        for (ImageEntry entry : imageEntries) {
            // One image at a time, so a large campaign is never in memory all at once.
            StoredImage image = images.findById(entry.id()).orElseThrow();
            byte[] data = image.getData();
            zip.putNextEntry(uncompressed(entry.file(), data));
            zip.write(data);
            zip.closeEntry();
            entityManager.detach(image);
        }
        zip.finish();
    }

    private static ImageEntry imageEntry(ImageDto image) {
        return new ImageEntry(image.id(), image.name(), image.type(), image.contentType(),
                "images/" + image.id() + extensionOf(image.contentType()), image.createdAt());
    }

    private static String extensionOf(String contentType) {
        return switch (contentType) {
            case "image/png" -> ".png";
            case "image/jpeg" -> ".jpg";
            case "image/gif" -> ".gif";
            case "image/webp" -> ".webp";
            default -> ".bin";
        };
    }

    private MapEntry mapEntry(GameMap map) {
        UUID mapId = map.getId();
        return new MapEntry(
                mapId,
                map.getName(),
                map.getMapImageId(),
                map.getWorldWidth(),
                map.getWorldHeight(),
                map.getOriginX(),
                map.getOriginY(),
                map.isShowGrid(),
                map.getImageScale(),
                map.getImageOffsetX(),
                map.getImageOffsetY(),
                map.getGridOpacity(),
                map.getGridColor(),
                map.isFogEnabled(),
                map.isAutoRecalculateFog(),
                map.isRevealed(),
                map.getSortOrder(),
                map.getCreatedAt(),
                tokens.findByMapIdOrderByCreatedAt(mapId).stream()
                        .map(t -> new TokenEntry(t.getType(), t.getLabel(), t.getDescription(), t.getX(), t.getY(),
                                t.getColor(), t.getImageId(), t.getVisionRadius(), t.getCreatedAt()))
                        .toList(),
                walls.findByMapIdOrderByCreatedAt(mapId).stream()
                        .map(w -> new WallEntry(w.getId(), w.getX1(), w.getY1(), w.getX2(), w.getY2(), w.getKind(),
                                w.isDoorOpen(), w.isRevealed(), w.getColor(), w.getCreatedAt()))
                        .toList(),
                strokes.findByMapIdOrderByCreatedAt(mapId).stream()
                        .map(s -> new StrokeEntry(s.getColor(), s.getWidth(), StrokeDto.from(s).points(),
                                s.isPlayerDrawn(), s.getCreatedAt()))
                        .toList(),
                notes.findByMapIdOrderByCreatedAt(mapId).stream()
                        .map(n -> new NoteEntry(n.getTitle(), n.getPlayerText(), n.getGmText(), n.getX(), n.getY(),
                                n.isRevealed(), n.getCreatedAt()))
                        .toList(),
                fogStates.findById(mapId)
                        .map(f -> new FogEntry(base64(f.getVisible()), base64(f.getExplored()),
                                base64(f.getSeenWalls()), base64(f.getSight())))
                        .orElse(null));
    }

    private static ZipEntry uncompressed(String name, byte[] data) {
        ZipEntry entry = new ZipEntry(name);
        CRC32 crc = new CRC32();
        crc.update(data);
        entry.setMethod(ZipEntry.STORED);
        entry.setSize(data.length);
        entry.setCompressedSize(data.length);
        entry.setCrc(crc.getValue());
        return entry;
    }

    // ---- import ----

    /**
     * Creates a new campaign from an archive made by {@link #export}. The actor becomes its game master; the
     * returned info (with the new join code and the game master's rejoin key) lets them enter it.
     */
    public SessionInfo importArchive(ParticipantPrincipal actor, InputStream in) {
        Access.requireGm(actor);
        Contents contents = read(in);
        CampaignArchive archive = parse(contents.campaign());
        if (archive.formatVersion() < 1 || archive.formatVersion() > CampaignArchive.FORMAT_VERSION) {
            throw Errors.badRequest("This archive was made by a newer version of RemoteRPG");
        }

        GameSession session = new GameSession(text(archive.name(), MAX_SESSION_NAME, "Campaign name"),
                sessionService.newJoinCode());
        session.setPlayersMoveAnyPc(archive.playersMoveAnyPc());
        session.setPlayersAddTokens(archive.playersAddTokens());
        session.setPlayersDraw(archive.playersDraw());
        if (archive.doorThickness() < BoardService.MIN_DOOR_THICKNESS
                || archive.doorThickness() > BoardService.MAX_DOOR_THICKNESS) {
            throw Errors.badRequest("The door thickness must be between " + BoardService.MIN_DOOR_THICKNESS + " and "
                    + BoardService.MAX_DOOR_THICKNESS + " pixels");
        }
        session.setDoorThickness(archive.doorThickness());
        sessions.save(session);
        UUID sessionId = session.getId();

        String gmName = participants.findById(actor.participantId())
                .map(Participant::getDisplayName)
                .orElse("Game Master");
        Participant gm = participants.save(new Participant(sessionId, gmName, Role.GM));

        Map<UUID, UUID> imageIds = importImages(sessionId, listOf(archive.images()), contents.files());

        List<MapEntry> mapEntries = new ArrayList<>(listOf(archive.maps()));
        if (mapEntries.isEmpty() || mapEntries.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("A campaign needs at least one map");
        }
        if (mapEntries.size() > MapService.MAX_MAPS) {
            throw Errors.badRequest("A campaign can have at most " + MapService.MAX_MAPS + " maps");
        }
        mapEntries.sort(Comparator.comparingInt(MapEntry::sortOrder));
        for (int i = 0; i < mapEntries.size(); i++) {
            importMap(sessionId, i, mapEntries.get(i), imageIds);
        }
        return SessionService.info(session, gm);
    }

    private record Contents(byte[] campaign, Map<String, byte[]> files) {
    }

    private static Contents read(InputStream in) {
        byte[] campaign = null;
        Map<String, byte[]> files = new HashMap<>();
        long total = 0;
        try {
            ZipInputStream zip = new ZipInputStream(in);
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (entry.isDirectory()) {
                    continue;
                }
                if (files.size() >= MAX_FILES) {
                    throw Errors.badRequest("The archive has more than " + MAX_FILES + " files");
                }
                boolean isCampaign = CAMPAIGN_FILE.equals(entry.getName());
                byte[] data = readAtMost(zip, isCampaign ? MAX_CAMPAIGN_BYTES : MAX_IMAGE_BYTES, entry.getName());
                total += data.length;
                if (total > MAX_TOTAL_BYTES) {
                    throw Errors.badRequest("The archive is too large when unpacked");
                }
                if (isCampaign) {
                    campaign = data;
                } else {
                    files.put(entry.getName(), data);
                }
            }
        } catch (ZipException e) {
            throw Errors.badRequest("The file is not a valid campaign archive");
        } catch (IOException e) {
            throw Errors.badRequest("Could not read the archive");
        }
        if (campaign == null) {
            throw Errors.badRequest("The file is not a campaign archive: " + CAMPAIGN_FILE + " is missing");
        }
        return new Contents(campaign, files);
    }

    private static byte[] readAtMost(InputStream in, long max, String name) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[64 * 1024];
        long size = 0;
        int read;
        while ((read = in.read(chunk)) != -1) {
            size += read;
            if (size > max) {
                throw Errors.badRequest(name + " in the archive is too large");
            }
            buffer.write(chunk, 0, read);
        }
        return buffer.toByteArray();
    }

    private CampaignArchive parse(byte[] campaign) {
        try {
            CampaignArchive archive = json.readValue(campaign, CampaignArchive.class);
            if (archive == null) {
                throw Errors.badRequest(CAMPAIGN_FILE + " is empty");
            }
            return archive;
        } catch (JacksonException e) {
            throw Errors.badRequest(CAMPAIGN_FILE + " is not valid: " + e.getOriginalMessage());
        }
    }

    /** Stores the images and returns their new ids by their ids in the archive. */
    private Map<UUID, UUID> importImages(UUID sessionId, List<ImageEntry> entries, Map<String, byte[]> files) {
        Map<UUID, UUID> ids = new HashMap<>();
        if (entries.size() > MAX_FILES) {
            throw Errors.badRequest("The archive has more than " + MAX_FILES + " images");
        }
        for (ImageEntry entry : entries) {
            if (entry == null || entry.id() == null || ids.containsKey(entry.id())) {
                throw Errors.badRequest("Every image needs its own id");
            }
            if (entry.type() == null) {
                throw Errors.badRequest("Image type is required");
            }
            byte[] data = entry.file() == null ? null : files.get(entry.file());
            if (data == null || data.length == 0) {
                throw Errors.badRequest("The archive lacks the image file " + entry.file());
            }
            String contentType = ImageService.detectContentType(data);
            if (contentType == null) {
                throw Errors.badRequest("Only PNG, JPEG, GIF and WebP images are supported: " + entry.file());
            }
            String name = entry.name() == null ? "" : entry.name().strip();
            if (name.isEmpty()) {
                name = "image";
            } else if (name.length() > MAX_IMAGE_NAME) {
                name = name.substring(0, MAX_IMAGE_NAME);
            }
            StoredImage image = new StoredImage(sessionId, name, entry.type(), contentType, data);
            image.setCreatedAt(createdAt(entry.createdAt()));
            ids.put(entry.id(), images.save(image).getId());
        }
        return ids;
    }

    private void importMap(UUID sessionId, int sortOrder, MapEntry entry, Map<UUID, UUID> imageIds) {
        String name = text(entry.name(), MapService.MAX_NAME_LENGTH, "Map name");
        GameMap map = new GameMap(sessionId, name, sortOrder, entry.revealed());
        if (entry.worldWidth() < 100 || entry.worldHeight() < 100 || entry.worldWidth() > MapService.MAX_WORLD_SIZE
                || entry.worldHeight() > MapService.MAX_WORLD_SIZE) {
            throw Errors.badRequest("Map size must be between 100 and " + MapService.MAX_WORLD_SIZE + " pixels");
        }
        BoardService.requireCoordinate(entry.originX());
        BoardService.requireCoordinate(entry.originY());
        if (!Double.isFinite(entry.imageScale()) || entry.imageScale() < MapService.MIN_IMAGE_SCALE
                || entry.imageScale() > MapService.MAX_IMAGE_SCALE) {
            throw Errors.badRequest("The picture scale must be between " + Math.round(MapService.MIN_IMAGE_SCALE * 100)
                    + "% and " + Math.round(MapService.MAX_IMAGE_SCALE * 100) + "%");
        }
        if (Math.abs(entry.imageOffsetX()) > MapService.MAX_IMAGE_OFFSET
                || Math.abs(entry.imageOffsetY()) > MapService.MAX_IMAGE_OFFSET) {
            throw Errors.badRequest("The picture can be moved at most " + MapService.MAX_IMAGE_OFFSET
                    + " pixels in each direction");
        }
        if (!Double.isFinite(entry.gridOpacity()) || entry.gridOpacity() < MapService.MIN_GRID_OPACITY
                || entry.gridOpacity() > 1) {
            throw Errors.badRequest("The grid opacity must be between " + Math.round(MapService.MIN_GRID_OPACITY * 100)
                    + "% and 100%");
        }
        if (entry.gridColor() == null || !MapService.GRID_COLOR.matcher(entry.gridColor()).matches()) {
            throw Errors.badRequest("Grid color must be a hex value like #aabbcc");
        }
        map.setMapImageId(imageId(entry.mapImageId(), imageIds));
        map.setWorldWidth(entry.worldWidth());
        map.setWorldHeight(entry.worldHeight());
        map.setOriginX(entry.originX());
        map.setOriginY(entry.originY());
        map.setShowGrid(entry.showGrid());
        map.setImageScale(entry.imageScale());
        map.setImageOffsetX(entry.imageOffsetX());
        map.setImageOffsetY(entry.imageOffsetY());
        map.setGridOpacity(entry.gridOpacity());
        map.setGridColor(entry.gridColor().toLowerCase(Locale.ROOT));
        map.setFogEnabled(entry.fogEnabled());
        map.setAutoRecalculateFog(entry.autoRecalculateFog());
        map.setCreatedAt(createdAt(entry.createdAt()));
        UUID mapId = maps.save(map).getId();

        importTokens(sessionId, mapId, listOf(entry.tokens()), imageIds);
        Map<UUID, UUID> wallIds = importWalls(sessionId, mapId, listOf(entry.walls()));
        importStrokes(sessionId, mapId, listOf(entry.strokes()));
        importNotes(sessionId, mapId, listOf(entry.notes()));
        if (entry.fog() != null) {
            importFog(mapId, entry.fog(), wallIds);
        }
    }

    private void importTokens(UUID sessionId, UUID mapId, List<TokenEntry> entries, Map<UUID, UUID> imageIds) {
        limit(entries, BoardService.MAX_TOKENS_PER_MAP, "tokens");
        for (TokenEntry entry : entries) {
            if (entry.type() == null) {
                throw Errors.badRequest("Token type is required");
            }
            String label = text(entry.label(), MAX_TOKEN_LABEL, "Token label");
            BoardService.requireCoordinate(entry.x());
            BoardService.requireCoordinate(entry.y());
            BoardService.requireColor(entry.color());
            if (entry.visionRadius() < 0 || entry.visionRadius() > BoardService.MAX_VISION_RADIUS) {
                throw Errors.badRequest("Vision must be between 0 and " + BoardService.MAX_VISION_RADIUS + " squares");
            }
            Token token = new Token(sessionId, mapId, entry.type(), label, entry.x(), entry.y(), entry.color(), null,
                    imageId(entry.imageId(), imageIds));
            token.setDescription(BoardService.description(entry.description()));
            token.setVisionRadius(entry.visionRadius());
            token.setCreatedAt(createdAt(entry.createdAt()));
            tokens.save(token);
        }
    }

    /** Stores the walls and returns their new ids by their ids in the archive, for the fog's seen walls. */
    private Map<UUID, UUID> importWalls(UUID sessionId, UUID mapId, List<WallEntry> entries) {
        limit(entries, BoardService.MAX_WALLS_PER_MAP, "walls");
        Map<UUID, UUID> ids = new HashMap<>();
        for (WallEntry entry : entries) {
            if (entry.kind() == null) {
                throw Errors.badRequest("Wall kind is required");
            }
            BoardService.requireCoordinate(entry.x1());
            BoardService.requireCoordinate(entry.y1());
            BoardService.requireCoordinate(entry.x2());
            BoardService.requireCoordinate(entry.y2());
            if (Math.hypot(entry.x2() - entry.x1(), entry.y2() - entry.y1()) < 1) {
                throw Errors.badRequest("Wall is too short");
            }
            if (entry.color() != null) {
                BoardService.requireColor(entry.color());
            }
            Wall wall = new Wall(sessionId, mapId, entry.x1(), entry.y1(), entry.x2(), entry.y2(), entry.kind());
            wall.setDoorOpen(entry.doorOpen());
            wall.setRevealed(entry.revealed());
            wall.setColor(entry.color() == null ? null : entry.color().toLowerCase(Locale.ROOT));
            wall.setCreatedAt(createdAt(entry.createdAt()));
            UUID id = walls.save(wall).getId();
            if (entry.id() != null) {
                ids.put(entry.id(), id);
            }
        }
        return ids;
    }

    private void importStrokes(UUID sessionId, UUID mapId, List<StrokeEntry> entries) {
        limit(entries, BoardService.MAX_STROKES_PER_MAP, "drawings");
        for (StrokeEntry entry : entries) {
            BoardService.requireColor(entry.color());
            if (!Double.isFinite(entry.width()) || entry.width() < 0.5) {
                throw Errors.badRequest("Stroke width must be at least 0.5");
            }
            List<Double> points = entry.points();
            if (points == null || points.size() < 2 || points.size() % 2 != 0
                    || points.size() > BoardService.MAX_STROKE_VALUES || points.stream().anyMatch(Objects::isNull)) {
                throw Errors.badRequest("Invalid stroke points");
            }
            points.forEach(BoardService::requireCoordinate);
            String serialized = points.stream()
                    .map(d -> Double.toString(BoardService.round(d)))
                    .collect(Collectors.joining(","));
            Stroke stroke = new Stroke(sessionId, mapId, entry.color(), entry.width(), serialized, entry.playerDrawn());
            stroke.setCreatedAt(createdAt(entry.createdAt()));
            strokes.save(stroke);
        }
    }

    private void importNotes(UUID sessionId, UUID mapId, List<NoteEntry> entries) {
        limit(entries, BoardService.MAX_NOTES_PER_MAP, "notes");
        for (NoteEntry entry : entries) {
            BoardService.requireCoordinate(entry.x());
            BoardService.requireCoordinate(entry.y());
            Note note = new Note(UUID.randomUUID(), sessionId, mapId, BoardService.noteTitle(entry.title()), entry.x(),
                    entry.y());
            note.setPlayerText(BoardService.noteText(entry.playerText()));
            note.setGmText(BoardService.noteText(entry.gmText()));
            note.setRevealed(entry.revealed());
            note.setCreatedAt(createdAt(entry.createdAt()));
            notes.save(note);
        }
    }

    private void importFog(UUID mapId, FogEntry entry, Map<UUID, UUID> wallIds) {
        byte[] visible = decode(entry.visible(), MAX_FOG_BITMAP_BYTES);
        byte[] explored = decode(entry.explored(), MAX_FOG_BITMAP_BYTES);
        byte[] seenWalls = SeenWalls.fromBytes(decode(entry.seenWalls(), MAX_FOG_BYTES)).renamed(wallIds).toBytes();
        byte[] sight = decode(entry.sight(), MAX_FOG_BYTES);
        requireSight(sight);
        fogStates.save(new FogState(mapId, visible, explored, seenWalls, sight));
    }

    /** Checks the fields of vision have the layout of {@code Sights.encode}, since clients draw them as they are. */
    private static void requireSight(byte[] sight) {
        ByteBuffer buffer = ByteBuffer.wrap(sight);
        while (buffer.hasRemaining()) {
            if (buffer.remaining() < 4 * Float.BYTES) {
                throw Errors.badRequest("Invalid fog of war");
            }
            buffer.position(buffer.position() + 3 * Float.BYTES);
            float points = buffer.getFloat();
            if (!(points >= 0) || points != Math.floor(points)
                    || (long) points * 2 * Float.BYTES > buffer.remaining()) {
                throw Errors.badRequest("Invalid fog of war");
            }
            buffer.position(buffer.position() + (int) points * 2 * Float.BYTES);
        }
    }

    // ---- helpers ----

    private GameSession session(UUID sessionId) {
        return sessions.findById(sessionId).orElseThrow(() -> Errors.notFound("Session not found"));
    }

    private static UUID imageId(UUID archived, Map<UUID, UUID> imageIds) {
        if (archived == null) {
            return null;
        }
        UUID id = imageIds.get(archived);
        if (id == null) {
            throw Errors.badRequest("Unknown image");
        }
        return id;
    }

    private static String text(String value, int max, String what) {
        String trimmed = value == null ? "" : value.strip();
        if (trimmed.isEmpty() || trimmed.length() > max) {
            throw Errors.badRequest(what + " must be 1-" + max + " characters");
        }
        return trimmed;
    }

    private static void limit(List<?> entries, int max, String what) {
        if (entries.size() > max) {
            throw Errors.badRequest("A map can have at most " + max + " " + what);
        }
        if (entries.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("The archive has an empty entry among the " + what);
        }
    }

    private static <T> List<T> listOf(List<T> list) {
        return list == null ? List.of() : list;
    }

    private static Instant createdAt(Instant archived) {
        return archived == null ? Instant.now() : archived;
    }

    private static String base64(byte[] data) {
        return Base64.getEncoder().encodeToString(data);
    }

    private static byte[] decode(String value, int max) {
        if (value == null) {
            return new byte[0];
        }
        try {
            byte[] data = Base64.getDecoder().decode(value);
            if (data.length > max) {
                throw Errors.badRequest("Invalid fog of war");
            }
            return data;
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("Invalid fog of war");
        }
    }
}
