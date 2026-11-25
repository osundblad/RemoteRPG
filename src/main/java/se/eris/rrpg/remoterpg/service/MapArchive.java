package se.eris.rrpg.remoterpg.service;

import jakarta.persistence.EntityManager;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.AreaDto;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.FloorEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.FogEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.ImageEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.MapEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.NoteEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.ObjectEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.StrokeEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.TokenEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.TokenStateEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.WallEntry;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.fog.SeenWalls;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Maps as they are in archives: a campaign's ({@link ArchiveService}) and a single map's ({@link MapFileService}), with
 * what is on them and their pictures. In the transaction of the caller, who has checked who may.
 */
@Component
class MapArchive {

    /** The fog bitmaps are at most {@code FogGrid.MAX_CELLS} bits; the fields of vision are larger. */
    private static final int MAX_FOG_BITMAP_BYTES = 64 * 1024;
    private static final int MAX_FOG_BYTES = 4 * 1024 * 1024;
    private static final int MAX_IMAGE_NAME = 100;
    private static final int MAX_TOKEN_LABEL = 50;

    private final GameMapRepository maps;
    private final TokenRepository tokens;
    private final WallRepository walls;
    private final StrokeRepository strokes;
    private final NoteRepository notes;
    private final MapObjectRepository objects;
    private final MapFloorRepository floors;
    private final StoredImageRepository images;
    private final FogStateRepository fogStates;
    private final EntityManager entityManager;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;

    MapArchive(GameMapRepository maps, TokenRepository tokens, WallRepository walls, StrokeRepository strokes,
               NoteRepository notes, MapObjectRepository objects, MapFloorRepository floors,
               StoredImageRepository images,
               FogStateRepository fogStates, EntityManager entityManager, TokenCache tokenCache) {
        this.maps = maps;
        this.tokens = tokens;
        this.walls = walls;
        this.strokes = strokes;
        this.notes = notes;
        this.objects = objects;
        this.floors = floors;
        this.images = images;
        this.fogStates = fogStates;
        this.entityManager = entityManager;
        this.tokenCache = tokenCache;
    }

    /** The picture as an archive lists it. */
    static ImageEntry imageEntry(ImageDto image) {
        boolean floor = image.type() == ImageType.FLOOR;
        return new ImageEntry(image.id(), image.name(), image.folder(), floor ? ImageType.BACKGROUND : image.type(),
                image.contentType(), "images/" + image.id() + extensionOf(image.contentType()), image.createdAt(),
                floor ? true : null, image.builtin());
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

    /** Everything about the map, for an archive. */
    MapEntry entry(GameMap map, Map<UUID, String> stateNames) {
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
                        .map(t -> new TokenEntry(t.getType(), t.getLabel(),
                                tokenCache.descriptionOf(t.getSessionId(), t.getCharacterId()), t.getX(), t.getY(),
                                t.getColor(), t.getImageId(), t.getVisionRadius(), t.getCreatedAt(), t.isRevealed(),
                                t.getCharacterId(), t.getRotation(), t.isActed(), t.getStates().stream()
                                .map(s -> new TokenStateEntry(stateNames.get(s.getStateId()), s.getTurnsLeft()))
                                .toList(), t.getDarkSight(), t.getLight()))
                        .toList(),
                walls.findByMapIdOrderByCreatedAt(mapId).stream()
                        .map(w -> new WallEntry(w.getId(), w.getX1(), w.getY1(), w.getX2(), w.getY2(), w.getKind(),
                                w.isDoorOpen(), w.isRevealed(), w.getColor(), w.getCreatedAt(), w.getObjectId()))
                        .toList(),
                strokes.findByMapIdOrderByCreatedAt(mapId).stream()
                        .map(s -> new StrokeEntry(s.getColor(), s.getWidth(), StrokeDto.from(s).pointList(),
                                s.isPlayerDrawn(), s.getCreatedAt()))
                        .toList(),
                notes.findByMapIdOrderByCreatedAt(mapId).stream()
                        .map(n -> new NoteEntry(n.getTitle(), n.getPlayerText(), n.getGmText(), n.getX(), n.getY(),
                                n.isRevealed(), n.getCreatedAt()))
                        .toList(),
                fogStates.findById(mapId)
                        .map(f -> new FogEntry(base64(f.getVisible()), base64(f.getExplored()),
                                base64(f.getSeenWalls()), base64(f.getSight()),
                                f.getLitSight() == null ? null : base64(f.getLitSight())))
                        .orElse(null),
                objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).stream()
                        .map(o -> new ObjectEntry(o.getName(), o.getImageId(), o.getX(), o.getY(), o.getWidth(),
                                o.getHeight(), o.getRotation(), o.isPlayersCanMove(), o.isRevealed(),
                                o.getCreatedAt(), o.isBlocksVision(), o.isRound(), o.getColor(), o.getDescription(),
                                o.getVisionLimit(), o.getOpacity(), o.getOverheadImageId(), o.getId(), o.isLocked(),
                                o.getLight()))
                        .toList(),
                map.getBackgroundColor(),
                map.getDefaultVisionRadius(),
                map.isTurnsEnabled(),
                map.getTurn(),
                map.isStatesEnabled(),
                map.isStateTurnsGmOnly(),
                AreaDto.from(map.getPcArea()),
                AreaDto.from(map.getNpcArea()),
                AreaDto.from(map.getObjectArea()),
                map.isDark(),
                map.getAmbientLight(),
                map.isBakedLighting(),
                map.getAmbientSight(),
                floors.findByMapIdStacked(mapId).stream()
                        .map(f -> new FloorEntry(f.getName(), FloorDto.from(f).pointList(), f.getImageId(),
                                f.getTileSquares(), f.getRotation(), f.getOffsetX(), f.getOffsetY(), f.getSoftEdge(),
                                f.getOpacity(), f.getCreatedAt()))
                        .toList());
    }

    /** Writes the pictures' files to the archive, one at a time, so a large campaign is never in memory all at once. */
    void writeImages(List<ImageEntry> entries, ZipOutputStream zip) throws IOException {
        for (ImageEntry entry : entries) {
            StoredImage image = images.findById(entry.id()).orElseThrow();
            byte[] data = image.getData();
            zip.putNextEntry(uncompressed(entry.file(), data));
            zip.write(data);
            zip.closeEntry();
            entityManager.detach(image);
        }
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

    /**
     * Stores the images and returns their new ids by their ids in the archive. With {@code reuse}, one the campaign has
     * already, as the file was exported from it, is used rather than stored again.
     */
    Map<UUID, UUID> importImages(UUID sessionId, List<ImageEntry> entries, ArchiveFile files, boolean reuse) {
        Map<UUID, UUID> ids = new HashMap<>();
        if (entries.size() > ArchiveService.MAX_FILES) {
            throw Errors.badRequest("The archive has more than " + ArchiveService.MAX_FILES + " images");
        }
        for (ImageEntry entry : entries) {
            if (entry == null || entry.id() == null || ids.containsKey(entry.id())) {
                throw Errors.badRequest("Every image needs its own id");
            }
            if (entry.type() == null) {
                throw Errors.badRequest("Image type is required");
            }
            byte[] data = files.file(entry.file());
            if (data == null || data.length == 0) {
                throw Errors.badRequest("The archive lacks the image file " + entry.file());
            }
            if (reuse && isCampaigns(sessionId, entry.id(), data)) {
                ids.put(entry.id(), entry.id());
                continue;
            }
            String builtin = builtin(entry);
            UUID present = builtin == null ? null : images.findIdOfBuiltin(sessionId, builtin).orElse(null);
            if (present != null) {
                ids.put(entry.id(), present);
                continue;
            }
            String contentType = ImageService.detectContentType(data);
            if (contentType == null) {
                throw Errors.badRequest("Only PNG, JPEG, GIF and WebP images are supported: " + entry.file());
            }
            ImageService.requireSize(data, entry.file());
            String name = entry.name() == null ? "" : entry.name().strip();
            if (name.isEmpty()) {
                name = "image";
            } else if (name.length() > MAX_IMAGE_NAME) {
                name = name.substring(0, MAX_IMAGE_NAME);
            }
            StoredImage image = new StoredImage(sessionId, name,
                    Boolean.TRUE.equals(entry.floor()) ? ImageType.FLOOR : entry.type(), contentType, data);
            image.setBuiltin(builtin);
            image.setFolder(ImageService.folder(entry.folder()));
            image.setCreatedAt(createdAt(entry.createdAt()));
            StoredImage saved = images.save(image);
            // Let go of the picture once it is written, so the import holds one at a time
            entityManager.flush();
            entityManager.detach(saved);
            ids.put(entry.id(), saved.getId());
        }
        return ids;
    }

    /** Which of the app's own floor textures the picture is; null for another. */
    private static String builtin(ImageEntry entry) {
        return Boolean.TRUE.equals(entry.floor()) && entry.builtin() != null
                && ImageService.isBuiltin(entry.builtin()) ? entry.builtin() : null;
    }

    /** Whether the campaign has this very picture. */
    private boolean isCampaigns(UUID sessionId, UUID imageId, byte[] data) {
        StoredImage image = images.findByIdAndSessionId(imageId, sessionId).orElse(null);
        if (image == null) {
            return false;
        }
        boolean same = Arrays.equals(image.getData(), data);
        entityManager.detach(image);
        return same;
    }

    /**
     * Adds the map to the campaign, checked as when it is edited on the board; its new id. {@code imageIds} gives the
     * campaign's images by their ids in the archive, {@code states} its states by name. Adds the characters of the tokens
     * to {@code characterIds} (archived id to new one) and {@code descriptions}.
     */
    UUID importMap(UUID sessionId, int sortOrder, MapEntry entry, Map<UUID, UUID> imageIds,
                           Map<UUID, UUID> characterIds, Map<UUID, String> descriptions,
                           Map<String, CampaignState> states) {
        String name = ArchiveFile.text(entry.name(), MapService.MAX_NAME_LENGTH, "Map name");
        GameMap map = new GameMap(sessionId, name, sortOrder, entry.revealed());
        if (entry.worldWidth() < 100 || entry.worldHeight() < 100 || entry.worldWidth() > MapService.MAX_WORLD_SIZE
                || entry.worldHeight() > MapService.MAX_WORLD_SIZE) {
            throw Errors.badRequest("Map size must be between 100 and " + MapService.MAX_WORLD_SIZE + " pixels");
        }
        BoardValidation.requireCoordinate(entry.originX());
        BoardValidation.requireCoordinate(entry.originY());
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
        String backgroundColor = entry.backgroundColor() == null ? GameMap.DEFAULT_BACKGROUND_COLOR
                : entry.backgroundColor();
        if (!MapService.GRID_COLOR.matcher(backgroundColor).matches()) {
            throw Errors.badRequest("Background color must be a hex value like #aabbcc");
        }
        int defaultVision = entry.defaultVisionRadius() == null ? GameMap.DEFAULT_VISION_RADIUS
                : entry.defaultVisionRadius();
        MapService.requireDefaultVision(defaultVision);
        int turn = entry.turn() == null ? 1 : entry.turn();
        BoardValidation.requireTurn(turn);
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
        map.setBackgroundColor(backgroundColor.toLowerCase(Locale.ROOT));
        map.setDark(Boolean.TRUE.equals(entry.dark()));
        map.setAmbientLight(entry.ambientLight() == null ? GameMap.DEFAULT_AMBIENT_LIGHT
                : MapService.ambientLight(entry.ambientLight()));
        map.setBakedLighting(Boolean.TRUE.equals(entry.bakedLighting()));
        map.setAmbientSight(entry.ambientSight() == null ? GameMap.DEFAULT_AMBIENT_SIGHT
                : MapService.ambientSight(entry.ambientSight()));
        map.setFogEnabled(entry.fogEnabled());
        map.setAutoRecalculateFog(entry.autoRecalculateFog());
        map.setDefaultVisionRadius(defaultVision);
        map.setTurnsEnabled(Boolean.TRUE.equals(entry.turnsEnabled()));
        map.setTurn(turn);
        map.setStatesEnabled(Boolean.TRUE.equals(entry.statesEnabled()));
        map.setStateTurnsGmOnly(!Boolean.FALSE.equals(entry.stateTurnsGmOnly()));
        map.setPcArea(MapService.placementArea(entry.pcArea()));
        map.setNpcArea(MapService.placementArea(entry.npcArea()));
        map.setObjectArea(MapService.placementArea(entry.objectArea()));
        map.setCreatedAt(createdAt(entry.createdAt()));
        UUID mapId = maps.save(map).getId();

        importTokens(sessionId, mapId, ArchiveFile.listOf(entry.tokens()), imageIds, characterIds, descriptions, states);
        // Objects first, so the walls that belong to them can say which.
        Map<UUID, UUID> objectIds = importObjects(sessionId, mapId, ArchiveFile.listOf(entry.objects()), imageIds);
        Map<UUID, UUID> wallIds = importWalls(sessionId, mapId, ArchiveFile.listOf(entry.walls()), objectIds);
        importFloors(sessionId, mapId, ArchiveFile.listOf(entry.floors()), imageIds);
        importStrokes(sessionId, mapId, ArchiveFile.listOf(entry.strokes()));
        importNotes(sessionId, mapId, ArchiveFile.listOf(entry.notes()));
        if (entry.fog() != null) {
            importFog(mapId, entry.fog(), wallIds);
        }
        return mapId;
    }

    /**
     * Stores the tokens, and gives {@code descriptions} the description of each new character: that of the first of its
     * tokens that has one. Each token in an archive has its character's description.
     */
    private void importTokens(UUID sessionId, UUID mapId, List<TokenEntry> entries, Map<UUID, UUID> imageIds,
                              Map<UUID, UUID> characterIds, Map<UUID, String> descriptions,
                              Map<String, CampaignState> states) {
        limit(entries, BoardValidation.MAX_TOKENS_PER_MAP, "tokens");
        for (TokenEntry entry : entries) {
            if (entry.type() == null) {
                throw Errors.badRequest("Token type is required");
            }
            String label = ArchiveFile.text(entry.label(), MAX_TOKEN_LABEL, "Token label");
            BoardValidation.requireCoordinate(entry.x());
            BoardValidation.requireCoordinate(entry.y());
            BoardValidation.requireColor(entry.color());
            if (entry.visionRadius() < 0 || entry.visionRadius() > BoardValidation.MAX_VISION_RADIUS) {
                throw Errors.badRequest("Vision must be between 0 and " + BoardValidation.MAX_VISION_RADIUS + " squares");
            }
            if (entry.rotation() != null && !Double.isFinite(entry.rotation())) {
                throw Errors.badRequest("Rotation out of range");
            }
            Token token = new Token(sessionId, mapId, entry.type(), label, entry.x(), entry.y(), entry.color(), null,
                    imageId(entry.imageId(), imageIds));
            token.setVisionRadius(entry.visionRadius());
            token.setDarkSight(entry.darkSight() == null ? 0 : BoardValidation.darkSight(entry.darkSight()));
            token.setLight(BoardValidation.light(entry.light()));
            token.setRotation(entry.rotation() == null ? 0 : BoardValidation.rotation(entry.rotation()));
            token.setRevealed(entry.type() == TokenType.PC || !Boolean.FALSE.equals(entry.revealed()));
            token.setActed(Boolean.TRUE.equals(entry.acted()));
            for (TokenStateEntry s : ArchiveFile.listOf(entry.states())) {
                CampaignState state = s == null ? null : states.get(s.name());
                if (state == null) {
                    throw Errors.badRequest("Token " + label + " is in a state the campaign does not have");
                }
                Integer turns = state.isHasDuration() ? s.turnsLeft() : null;
                if (turns != null && (turns < 1 || turns > BoardValidation.MAX_STATE_TURNS)) {
                    throw Errors.badRequest("Turns must be between 1 and " + BoardValidation.MAX_STATE_TURNS);
                }
                if (token.getStates().stream().noneMatch(t -> t.getStateId().equals(state.getId()))) {
                    token.getStates().add(new TokenState(state.getId(), turns));
                }
            }
            if (entry.characterId() != null) {
                token.setCharacterId(characterIds.computeIfAbsent(entry.characterId(), _ -> token.getId()));
            }
            String description = BoardValidation.description(entry.description());
            if (!description.isEmpty()) {
                descriptions.putIfAbsent(token.getCharacterId(), description);
            }
            token.setCreatedAt(createdAt(entry.createdAt()));
            tokens.save(token);
        }
    }

    /**
     * Stores the walls, belonging to the objects they belonged to ({@code objectIds}: archived id to new one), and
     * returns their new ids by their ids in the archive, for the fog's seen walls.
     */
    private Map<UUID, UUID> importWalls(UUID sessionId, UUID mapId, List<WallEntry> entries,
                                        Map<UUID, UUID> objectIds) {
        limit(entries, BoardValidation.MAX_WALLS_PER_MAP, "walls");
        Map<UUID, UUID> ids = new HashMap<>();
        for (WallEntry entry : entries) {
            if (entry.kind() == null) {
                throw Errors.badRequest("Wall kind is required");
            }
            BoardValidation.requireCoordinate(entry.x1());
            BoardValidation.requireCoordinate(entry.y1());
            BoardValidation.requireCoordinate(entry.x2());
            BoardValidation.requireCoordinate(entry.y2());
            if (Math.hypot(entry.x2() - entry.x1(), entry.y2() - entry.y1()) < 1) {
                throw Errors.badRequest("Wall is too short");
            }
            if (entry.color() != null) {
                BoardValidation.requireWallColor(entry.color());
            }
            Wall wall = new Wall(sessionId, mapId, entry.x1(), entry.y1(), entry.x2(), entry.y2(), entry.kind());
            wall.setDoorOpen(entry.doorOpen());
            wall.setRevealed(entry.revealed());
            wall.setColor(entry.color() == null ? null : entry.color().toLowerCase(Locale.ROOT));
            wall.setCreatedAt(createdAt(entry.createdAt()));
            wall.setObjectId(entry.objectId() == null ? null : objectIds.get(entry.objectId()));
            UUID id = walls.save(wall).getId();
            if (entry.id() != null) {
                ids.put(entry.id(), id);
            }
        }
        return ids;
    }

    private void importFloors(UUID sessionId, UUID mapId, List<FloorEntry> entries, Map<UUID, UUID> imageIds) {
        limit(entries, FloorValues.MAX_FLOORS_PER_MAP, "floors");
        int stackOrder = 0;
        int corners = 0;
        for (FloorEntry entry : entries) {
            MapFloor floor = new MapFloor(sessionId, mapId, ++stackOrder);
            FloorValues.set(floor, entry.name(), entry.points(), entry.tileSquares(), entry.rotation(),
                    entry.offsetX(), entry.offsetY(), entry.softEdge(), entry.opacity());
            floor.setImageId(imageId(entry.imageId(), imageIds));
            if (floor.getImageId() == null) {
                throw Errors.badRequest("A floor needs a texture");
            }
            floor.setCreatedAt(createdAt(entry.createdAt()));
            corners += FloorValues.corners(floor.getPoints());
            if (corners > FloorValues.MAX_CORNERS_PER_MAP) {
                throw Errors.badRequest("The map's floors have too many corners");
            }
            floors.save(floor);
        }
    }

    private void importStrokes(UUID sessionId, UUID mapId, List<StrokeEntry> entries) {
        limit(entries, BoardValidation.MAX_STROKES_PER_MAP, "drawings");
        for (StrokeEntry entry : entries) {
            BoardValidation.requireColor(entry.color());
            if (!Double.isFinite(entry.width()) || entry.width() < 0.5) {
                throw Errors.badRequest("Stroke width must be at least 0.5");
            }
            List<Double> points = entry.points();
            if (points == null || points.size() < 2 || points.size() % 2 != 0
                    || points.size() > BoardValidation.MAX_STROKE_VALUES || points.stream().anyMatch(Objects::isNull)) {
                throw Errors.badRequest("Invalid stroke points");
            }
            points.forEach(BoardValidation::requireCoordinate);
            String serialized = points.stream()
                    .map(d -> Double.toString(BoardValidation.round(d)))
                    .collect(Collectors.joining(","));
            Stroke stroke = new Stroke(sessionId, mapId, entry.color(), entry.width(), serialized, entry.playerDrawn());
            stroke.setCreatedAt(createdAt(entry.createdAt()));
            strokes.save(stroke);
        }
    }

    private void importNotes(UUID sessionId, UUID mapId, List<NoteEntry> entries) {
        limit(entries, BoardValidation.MAX_NOTES_PER_MAP, "notes");
        for (NoteEntry entry : entries) {
            BoardValidation.requireCoordinate(entry.x());
            BoardValidation.requireCoordinate(entry.y());
            Note note = new Note(UUID.randomUUID(), sessionId, mapId, BoardValidation.noteTitle(entry.title()), entry.x(),
                    entry.y());
            note.setPlayerText(BoardValidation.noteText(entry.playerText()));
            note.setGmText(BoardValidation.noteText(entry.gmText()));
            note.setRevealed(entry.revealed());
            note.setCreatedAt(createdAt(entry.createdAt()));
            notes.save(note);
        }
    }

    /** Stores the objects; gives the new id of each by its archived one, for the walls that belong to it. */
    private Map<UUID, UUID> importObjects(UUID sessionId, UUID mapId, List<ObjectEntry> entries,
                                          Map<UUID, UUID> imageIds) {
        Map<UUID, UUID> ids = new HashMap<>();
        limit(entries, BoardValidation.MAX_OBJECTS_PER_MAP, "objects");
        int stackOrder = 0;
        for (ObjectEntry entry : entries) {
            stackOrder++; // exported in drawing order, the bottom one first
            BoardValidation.requireCoordinate(entry.x());
            BoardValidation.requireCoordinate(entry.y());
            if (!Double.isFinite(entry.rotation())) {
                throw Errors.badRequest("Rotation out of range");
            }
            boolean round = Boolean.TRUE.equals(entry.round());
            String color = entry.color() == null ? MapObject.DEFAULT_COLOR : entry.color();
            BoardValidation.requireColor(color);
            double width = BoardValidation.objectSize(entry.width());
            MapObject object = new MapObject(sessionId, mapId, BoardValidation.objectName(entry.name()),
                    imageId(entry.imageId(), imageIds), entry.x(), entry.y(), width,
                    round ? width : BoardValidation.objectSize(entry.height()), stackOrder);
            object.setRound(round);
            object.setColor(color.toLowerCase(Locale.ROOT));
            object.setDescription(BoardValidation.description(entry.description()));
            object.setOverheadImageId(imageId(entry.overheadImageId(), imageIds));
            object.setRotation(BoardValidation.rotation(entry.rotation()));
            object.setPlayersCanMove(entry.playersCanMove());
            object.setLocked(Boolean.TRUE.equals(entry.locked()));
            object.setRevealed(entry.revealed());
            object.setBlocksVision(Boolean.TRUE.equals(entry.blocksVision()));
            object.setVisionLimit(BoardValidation.visionLimit(entry.visionLimit()));
            object.setLight(object.isDarkness() ? null : BoardValidation.light(entry.light()));
            object.setOpacity(entry.opacity() == null ? 1 : BoardValidation.opacity(entry.opacity()));
            object.setCreatedAt(createdAt(entry.createdAt()));
            UUID id = objects.save(object).getId();
            if (entry.id() != null) {
                ids.put(entry.id(), id);
            }
        }
        return ids;
    }

    private void importFog(UUID mapId, FogEntry entry, Map<UUID, UUID> wallIds) {
        byte[] visible = decode(entry.visible(), MAX_FOG_BITMAP_BYTES);
        byte[] explored = decode(entry.explored(), MAX_FOG_BITMAP_BYTES);
        byte[] seenWalls = SeenWalls.fromBytes(decode(entry.seenWalls(), MAX_FOG_BYTES)).renamed(wallIds).toBytes();
        byte[] sight = decode(entry.sight(), MAX_FOG_BYTES);
        requireSight(sight);
        byte[] litSight = entry.litSight() == null ? null : decode(entry.litSight(), MAX_FOG_BYTES);
        if (litSight != null) {
            requireSight(litSight);
        }
        FogState fog = new FogState(mapId, visible, explored, seenWalls, sight);
        fog.setLitSight(litSight);
        fogStates.save(fog);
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

    private static void limit(List<?> entries, int max, String what) {
        if (entries.size() > max) {
            throw Errors.badRequest("A map can have at most " + max + " " + what);
        }
        if (entries.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("The archive has an empty entry among the " + what);
        }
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
