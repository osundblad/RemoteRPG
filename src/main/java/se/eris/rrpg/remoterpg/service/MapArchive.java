package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.dto.Points;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.CombatDeck;
import se.eris.rrpg.remoterpg.domain.CombatEntry;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.ImageData;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapKind;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.domain.TokenSize;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallThickness;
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
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;

import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.BitSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.zip.ZipOutputStream;

/**
 * Maps as they are in archives: a campaign's ({@link ArchiveService}) and a single map's ({@link MapFileService}), with
 * what is on them and their pictures. In the transaction of the caller, who has checked who may.
 */
@Component
class MapArchive {

    /** The fog bitmaps are at most {@code FogGrid.MAX_CELLS} bits; what is seen of the walls may be larger. */
    private static final int MAX_FOG_BITMAP_BYTES = 64 * 1024;
    private static final int MAX_FOG_BYTES = 4 * 1024 * 1024;

    private final GameMapRepository maps;
    private final TokenRepository tokens;
    private final WallRepository walls;
    private final StrokeRepository strokes;
    private final NoteRepository notes;
    private final MapObjectRepository objects;
    private final MapFloorRepository floors;
    private final StoredImageRepository images;
    /** The pictures' bytes. */
    private final ImageDataRepository imageData;
    private final FogStateRepository fogStates;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    private final ImageService imageService;
    /** The maps' background designs, which travel with them. */
    private final BackgroundDesignService designs;
    /** The tags that join stairs, at most two objects of a map each. */
    private final StairsTags tags;
    /** What is on the travel maps. */
    private final TravelMaps travelMaps;
    private final TravelParties travelParties;

    MapArchive(GameMapRepository maps, TokenRepository tokens, WallRepository walls, StrokeRepository strokes,
               NoteRepository notes, MapObjectRepository objects, MapFloorRepository floors,
               StoredImageRepository images, ImageDataRepository imageData,
               FogStateRepository fogStates, TokenCache tokenCache,
               ImageService imageService, BackgroundDesignService designs, StairsTags tags,
               TravelMaps travelMaps, TravelParties travelParties) {
        this.travelParties = travelParties;
        this.travelMaps = travelMaps;
        this.tags = tags;
        this.imageService = imageService;
        this.designs = designs;
        this.maps = maps;
        this.tokens = tokens;
        this.walls = walls;
        this.strokes = strokes;
        this.notes = notes;
        this.objects = objects;
        this.floors = floors;
        this.images = images;
        this.imageData = imageData;
        this.fogStates = fogStates;
        this.tokenCache = tokenCache;
    }

    /** The picture as an archive lists it. */
    static @NonNull ImageEntry imageEntry(ImageDto image) {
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
    @NonNull MapEntry entry(GameMap map, Map<UUID, String> stateNames) {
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
                                .map(s -> new TokenStateEntry(stateNames.get(s.getStateId()), s.getTurnsLeft(),
                                        s.getTurnOf()))
                                .toList(), t.getDarkSight(), t.getLight(), t.getId(), t.getSize(),
                                t.getElevation()))
                        .toList(),
                walls.findByMapIdOrderByCreatedAt(mapId).stream()
                        .map(w -> new WallEntry(w.getId(), w.getX1(), w.getY1(), w.getX2(), w.getY2(), w.getKind(),
                                w.isDoorOpen(), w.isRevealed(), w.getColor(), w.getCreatedAt(), w.getObjectId(),
                                w.getThickness(), w.getCap(), w.getBends() == null ? null
                                : Points.boxed(Points.parse(w.getBends())), w.getCurveId()))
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
                                f.getDim() == null ? null : base64(f.getDim()), base64(f.getSeenWalls())))
                        .orElse(null),
                objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).stream()
                        .map(o -> new ObjectEntry(o.getName(), o.getImageId(), o.getX(), o.getY(), o.getWidth(),
                                o.getHeight(), o.getRotation(), o.isPlayersCanMove(), o.isRevealed(),
                                o.getCreatedAt(), o.isBlocksVision(), o.isRound(), o.getColor(), o.getDescription(),
                                o.getVisionLimit(), o.getOpacity(), o.getOverheadImageId(), o.getId(), o.isLocked(),
                                o.getLight(), o.getStairs().goNowhere() ? null : o.getStairs()))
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
                        .toList(),
                map.getCombat(),
                map.isHatching(),
                map.getHatchingColor(),
                designs.forArchive(mapId).orElse(null),
                map.getScale(),
                map.getTokenSnap(),
                map.getHighestAbove(),
                map.getDeepestBelow(),
                map.getGridShape(),
                map.isWallsStopTokens(),
                map.isWallsRouteTokens(),
                map.isExploreAlongWay(),
                map.getKind(),
                travelMaps.forArchive(map));
    }

    /** Writes the pictures' files to the archive, one at a time, so a large campaign is never in memory all at once. */
    void writeImages(List<ImageEntry> entries, ZipOutputStream zip) throws IOException {
        for (ImageEntry entry : entries) {
            // An export takes no turn, so a picture listed a moment ago can have been deleted meanwhile; the archive
            // already lists it, and could not be imported without its file.
            byte[] data = imageData.bytesOfImage(entry.id()).orElseThrow(() -> Errors.conflict(
                    "A picture was deleted while the file was being made; download it again"));
            zip.putNextEntry(Zips.storedEntry(entry.file(), data));
            zip.write(data);
            zip.closeEntry();
        }
    }

    /**
     * Stores the images and returns their new ids by their ids in the archive. With {@code reuse}, one the campaign has
     * already, as the file was exported from it, is used rather than stored again.
     */
    Map<UUID, UUID> importImages(UUID sessionId, List<ImageEntry> entries, ArchiveFile files, boolean reuse) {
        Map<UUID, UUID> ids = new HashMap<>();
        if (entries.size() > Zips.MAX_FILES) {
            throw Errors.badRequest("The archive has more than " + Zips.MAX_FILES + " images");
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
            String name = ImageService.pictureName(entry.name());
            if (name.isEmpty()) {
                name = "image";
            }
            String contentType = ImageService.pictureType(data,
                    "Only PNG, JPEG, GIF and WebP images are supported: " + entry.file(),
                    "The picture \"" + name + "\" (" + entry.file() + ")");
            StoredImage image = new StoredImage(sessionId, name,
                    Boolean.TRUE.equals(entry.floor()) ? ImageType.FLOOR : entry.type(), contentType);
            image.setBuiltin(builtin);
            image.setFolder(ImageService.folder(entry.folder()));
            image.setCreatedAt(createdAt(entry.createdAt()));
            ids.put(entry.id(), imageService.save(image, data).getId());
        }
        return ids;
    }

    /** Which of the app's own floor textures the picture is; null for another. */
    private static @Nullable String builtin(ImageEntry entry) {
        return Boolean.TRUE.equals(entry.floor()) && entry.builtin() != null
                && ImageService.isBuiltin(entry.builtin()) ? entry.builtin() : null;
    }

    /** Whether the campaign has this very picture: one with this id, showing the same bytes. */
    private boolean isCampaigns(UUID sessionId, UUID imageId, byte[] data) {
        return imageData.sha256Of(imageId, sessionId)
                .map(stored -> Arrays.equals(stored, ImageData.sha256(data)))
                .orElse(false);
    }

    /**
     * Adds the map to the campaign, checked as when it is edited on the board; its new id. {@code imageIds} gives the
     * campaign's images by their ids in the archive, {@code states} its states by name. Adds the characters of the tokens
     * to {@code characterIds} (archived id to new one) and {@code descriptions}.
     */
    UUID importMap(UUID sessionId, int sortOrder, MapEntry entry, Map<UUID, UUID> imageIds,
                           Map<UUID, UUID> characterIds, Map<UUID, String> descriptions,
                           Map<String, CampaignState> states) {
        String name = BoardValidation.name(entry.name(), MapService.MAX_NAME_LENGTH, "Map name");
        GameMap map = new GameMap(sessionId, name, sortOrder, entry.revealed());
        MapService.requireWorldSize(entry.worldWidth(), entry.worldHeight());
        BoardValidation.requireCoordinate(entry.originX());
        BoardValidation.requireCoordinate(entry.originY());
        MapService.requireImageScale(entry.imageScale());
        MapService.requireImageOffset(entry.imageOffsetX(), entry.imageOffsetY());
        MapService.requireGridOpacity(entry.gridOpacity());
        String gridColor = BoardValidation.solidColor(entry.gridColor(), "Grid color");
        String backgroundColor = BoardValidation.solidColor(entry.backgroundColor() == null
                ? GameMap.DEFAULT_BACKGROUND_COLOR : entry.backgroundColor(), "Background color");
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
        map.setGridColor(gridColor);
        map.setBackgroundColor(backgroundColor);
        map.setDark(Boolean.TRUE.equals(entry.dark()));
        map.setAmbientLight(entry.ambientLight() == null ? GameMap.DEFAULT_AMBIENT_LIGHT
                : MapService.ambientLight(entry.ambientLight()));
        map.setBakedLighting(Boolean.TRUE.equals(entry.bakedLighting()));
        map.setHatching(Boolean.TRUE.equals(entry.hatching()));
        map.setHatchingColor(entry.hatchingColor() == null ? null
                : BoardValidation.solidColor(entry.hatchingColor(), "Hatching color"));
        if (entry.scale() != null) {
            BoardValidation.requireScale(entry.scale());
        }
        map.setScale(entry.scale());
        map.setTokenSnap(entry.tokenSnap());
        map.setHighestAbove(BoardValidation.elevationLimitOrNone(entry.highestAbove(), "Highest above the ground"));
        map.setDeepestBelow(BoardValidation.elevationLimitOrNone(entry.deepestBelow(), "Deepest below the ground"));
        map.setGridShape(entry.gridShape() == null ? GridShape.SQUARES : entry.gridShape());
        map.setWallsStopTokens(Boolean.TRUE.equals(entry.wallsStopTokens()));
        map.setWallsRouteTokens(!Boolean.FALSE.equals(entry.wallsRouteTokens()));
        map.setExploreAlongWay(!Boolean.FALSE.equals(entry.exploreAlongWay()));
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
        if (entry.kind() == MapKind.TRAVEL) {
            return importTravelMap(map, entry, imageIds, characterIds, descriptions, states);
        }
        UUID mapId = maps.save(map).getId();

        Map<UUID, UUID> tokenIds = importTokens(sessionId, mapId, ArchiveFile.listOf(entry.tokens()), imageIds,
                characterIds, descriptions, states);
        Map<UUID, UUID> entryIds = new HashMap<>();
        if (entry.combat() != null) {
            map.setCombat(importedCombat(entry.combat(), tokenIds, entryIds));
            map.setTurnsEnabled(true);
            maps.save(map);
        }
        linkTurns(mapId, entryIds);
        // Objects first, so the walls that belong to them can say which.
        Map<UUID, UUID> objectIds = importObjects(sessionId, mapId, ArchiveFile.listOf(entry.objects()), imageIds);
        Map<UUID, UUID> wallIds = importWalls(sessionId, mapId, ArchiveFile.listOf(entry.walls()), objectIds);
        importFloors(sessionId, mapId, ArchiveFile.listOf(entry.floors()), imageIds);
        importStrokes(sessionId, mapId, ArchiveFile.listOf(entry.strokes()));
        importNotes(sessionId, mapId, ArchiveFile.listOf(entry.notes()));
        if (entry.fog() != null) {
            importFog(mapId, entry.fog(), wallIds);
        }
        designs.importDesign(mapId, entry.backgroundDesign(), imageIds);
        return mapId;
    }

    /**
     * Adds a travel map with its land, its sites and who is in its parties: the new id. What only other maps have is left out, whatever the file says, and
     * so is a background picture.
     */
    private UUID importTravelMap(GameMap map, MapEntry entry, Map<UUID, UUID> imageIds,
                                 Map<UUID, UUID> characterIds, Map<UUID, String> descriptions,
                                 Map<String, CampaignState> states) {
        map.setMapImageId(null);
        map.setOriginX(0);
        map.setOriginY(0);
        map.setFogEnabled(false);
        map.setAutoRecalculateFog(false);
        map.setTurnsEnabled(false);
        map.setStatesEnabled(false);
        map.setDark(false);
        map.setHatching(false);
        // One the file does not have is left out rather than refused: only the GM sees it, and it may have been deleted
        // while a version ran that does not know this use of it
        UUID pictureId = entry.travel() == null || entry.travel().picture() == null
                || entry.travel().picture().imageId() == null ? null
                : imageIds.get(entry.travel().picture().imageId());
        TravelMap land = TravelMaps.imported(map, entry.travel(), pictureId,
                archived -> imageId(archived, imageIds));
        maps.save(map);
        travelMaps.add(land);
        travelMaps.addSites(map.getSessionId(), land.grid(map.getGridShape()), map.getId(),
                ArchiveFile.listOf(entry.travel().sites()));
        // Each character is in the parties once, whatever the file says
        Set<UUID> characters = new HashSet<>();
        importTokens(map.getSessionId(), map.getId(), ArchiveFile.listOf(entry.tokens()).stream()
                .filter(token -> token.characterId() == null || characters.add(token.characterId())).toList(),
                imageIds, characterIds, descriptions, states);
        linkTurns(map.getId(), Map.of()); // no fight is there
        return map.getId();
    }

    /** Has the states of the map's tokens count on the turns of the fight's new entries, by the archived ones' ids. */
    private void linkTurns(UUID mapId, Map<UUID, UUID> entryIds) {
        for (Token token : tokens.findByMapIdOrderByCreatedAt(mapId)) {
            if (token.getStates().stream().anyMatch(s -> s.getTurnOf() != null)) {
                token.getStates().forEach(s -> s.setTurnOf(s.getTurnOf() == null ? null : entryIds.get(s.getTurnOf())));
                tokens.save(token);
            }
        }
    }

    /**
     * Has the sites of an imported travel map lead to the maps they did in the archive, and the PCs and NPCs be in the parties they
     * were, once those are there too.
     */
    void link(MapEntry entry, Map<UUID, UUID> mapIds, Map<UUID, UUID> characterIds) {
        if (entry.kind() == MapKind.TRAVEL) {
            travelMaps.linkSites(mapIds.get(entry.id()), ArchiveFile.listOf(entry.travel().sites()), mapIds);
            travelParties.linkMembers(mapIds.get(entry.id()), TravelMaps.partiesOf(entry.travel()), characterIds);
        }
    }

    /**
     * The fight of an archive, checked as the commands check what they bring, with its tokens' new ids
     * ({@code tokenIds}: archived id to new one): ids of tokens the map does not have are left out, and so are the
     * entries left with none, the extra turns of entries left out, and those past the most turns the rules allow. Its
     * entries get new ids; an extra turn has its own entry's PCs/NPCs. A card is kept when it is a card of a deck and no
     * other entry holds it; the deck keeps the cards of its kind that no entry holds. {@code entryIds} gets the entries'
     * new ids by their archived ones.
     */
    static Combat importedCombat(Combat archived, Map<UUID, UUID> tokenIds, Map<UUID, UUID> entryIds) {
        List<CombatEntry> entries = ArchiveFile.listOf(archived.getEntries());
        limit(entries, CombatTracker.MAX_ENTRIES, "entries in a fight");
        if (entries.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("A fight's entry is missing");
        }
        Combat combat = new Combat();
        combat.setStage(archived.getStage() == null ? Combat.Stage.GATHERING : archived.getStage());
        Set<UUID> placed = new HashSet<>();
        // The entries made of the archive's own entries, by the archived one and by its id.
        Map<CombatEntry, CombatEntry> made = new IdentityHashMap<>();
        Map<UUID, CombatEntry> own = new HashMap<>();
        for (CombatEntry e : entries) {
            if (e.getExtraOf() != null) {
                continue;
            }
            List<UUID> ids = ArchiveFile.listOf(e.getTokens()).stream().map(tokenIds::get).filter(Objects::nonNull)
                    .filter(placed::add).toList();
            boolean free = ArchiveFile.listOf(e.getTokens()).isEmpty();
            if (!free && ids.isEmpty()) {
                continue;
            }
            CombatEntry entry = new CombatEntry(ids,
                    free ? BoardValidation.name(e.getLabel(), CombatTracker.MAX_LABEL, "An entry's name") : null);
            entry.setSurprised(!free && e.isSurprised());
            entry.setHidden(free && e.isHidden());
            made.put(e, entry);
            if (e.getId() != null) {
                own.putIfAbsent(e.getId(), entry);
            }
        }
        Set<Integer> cards = new HashSet<>();
        Map<CombatEntry, Integer> turns = new IdentityHashMap<>();
        for (CombatEntry e : entries) {
            CombatEntry entry;
            if (e.getExtraOf() == null) {
                entry = made.get(e);
            } else {
                CombatEntry of = own.get(e.getExtraOf());
                entry = of == null || of.isFree() || turns.merge(of, 1, Integer::sum) >= InitiativeRules.MAX_TURNS
                        ? null : new CombatEntry(of.getTokens(), null);
                if (entry != null) {
                    entry.setExtraOf(of.getId());
                    entry.setSurprised(of.isSurprised());
                }
            }
            if (entry == null) {
                continue;
            }
            importedState(e, entry, cards);
            if (e.getId() != null) {
                entryIds.putIfAbsent(e.getId(), entry.getId());
            }
            if (e.getId() != null && e.getId().equals(archived.getCurrent())) {
                combat.setCurrent(entry.getId());
            }
            combat.getEntries().add(entry);
        }
        CombatDeck deck = archived.getDeck();
        if (deck != null && deck.getKind() != null) {
            List<Integer> left = ArchiveFile.listOf(deck.getLeft()).stream().filter(Objects::nonNull).distinct()
                    .filter(card -> card >= 1 && card <= MAX_CARD && !cards.contains(card)).toList();
            combat.setDeck(new CombatDeck(deck.getKind(), left));
        }
        if (combat.getStage() == Combat.Stage.RUNNING && combat.getCurrent() == null) {
            combat.setStage(Combat.Stage.ROUND_OVER);
        } else if (combat.getStage() != Combat.Stage.RUNNING) {
            combat.setCurrent(null);
        }
        return combat;
    }

    /** What an archived entry had done this round, its value and its card, checked; {@code cards}: those held. */
    private static void importedState(CombatEntry archived, CombatEntry entry, Set<Integer> cards) {
        Integer value = archived.getValue();
        if (value != null && !BoardValidation.within(value, InitiativeRolls.MAX_VALUE)) {
            throw Errors.badRequest("A fight's value is from -%d to %d".formatted(InitiativeRolls.MAX_VALUE,
                    InitiativeRolls.MAX_VALUE));
        }
        entry.setValue(value);
        Integer card = archived.getCard();
        if (card != null && card >= 1 && card <= MAX_CARD && cards.add(card)) {
            entry.setCard(card);
        }
        List<Double> ties = ArchiveFile.listOf(archived.getTies());
        entry.setTies(new ArrayList<>(ties.subList(0, Math.min(ties.size(), InitiativeRules.MAX_TIES))));
        entry.setTieRoll(archived.getTieRoll());
        entry.setActed(archived.isActed());
        entry.setPassed(archived.isPassed());
        entry.setHeld(archived.isHeld());
        entry.setWaited(archived.isWaited());
        entry.setStarted(archived.isStarted());
        entry.setEnded(archived.isEnded());
        entry.setKeepCard(archived.isKeepCard() && entry.getCard() != null);
        // Only a value worked out for a token has a problem: a free entry's is typed
        String problem = entry.isFree() ? "" : VisibleText.cleaned(archived.getProblem());
        entry.setProblem(problem.isEmpty() ? null : RollSize.cut(problem, InitiativeRolls.MAX_PROBLEM));
    }

    /** The highest card of any deck: the second Joker of the playing cards. */
    private static final int MAX_CARD = InitiativeCards.size(InitiativeRules.Deck.PLAYING_CARDS);

    /**
     * Stores the tokens, and gives {@code descriptions} the description of each new character: that of the first of its
     * tokens that has one. Each token in an archive has its character's description. Returns the new tokens' ids by
     * their ids in the archive, for its fight.
     */
    private Map<UUID, UUID> importTokens(UUID sessionId, UUID mapId, List<TokenEntry> entries,
                                         Map<UUID, UUID> imageIds, Map<UUID, UUID> characterIds,
                                         Map<UUID, String> descriptions, Map<String, CampaignState> states) {
        limit(entries, BoardValidation.MAX_TOKENS_PER_MAP, "tokens");
        Map<UUID, UUID> ids = new HashMap<>();
        for (TokenEntry entry : entries) {
            if (entry.type() == null) {
                throw Errors.badRequest("Token type is required");
            }
            String label = BoardValidation.name(entry.label(), BoardValidation.MAX_TOKEN_LABEL, "Token label");
            BoardValidation.requireCoordinate(entry.x());
            BoardValidation.requireCoordinate(entry.y());
            BoardValidation.requireColor(entry.color());
            int visionRadius = BoardValidation.visionRadius(entry.visionRadius());
            BoardValidation.requireRotation(entry.rotation());
            double size = BoardValidation.tokenSize(entry.size(), TokenSize.DEFAULT);
            Token token = new Token(sessionId, mapId, entry.type(), label, entry.x(), entry.y(), entry.color(), null,
                    imageId(entry.imageId(), imageIds));
            token.setSize(size);
            token.setElevation(BoardValidation.elevationOrGround(entry.elevation()));
            token.setVisionRadius(visionRadius);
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
                if (turns != null) {
                    BoardValidation.requireStateTurns(turns);
                }
                if (token.getStates().stream().noneMatch(t -> t.getStateId().equals(state.getId()))) {
                    // the entry it counts on gets its new id with the fight, which comes after the tokens
                    token.getStates().add(new TokenState(state.getId(), turns, turns == null ? null : s.turnOf()));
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
            if (entry.id() != null) {
                ids.putIfAbsent(entry.id(), token.getId());
            }
        }
        return ids;
    }

    /**
     * Stores the walls, belonging to the objects they belonged to ({@code objectIds}: archived id to new one), and
     * returns their new ids by their ids in the archive, for the fog's seen walls.
     */
    private Map<UUID, UUID> importWalls(UUID sessionId, UUID mapId, List<WallEntry> entries,
                                        Map<UUID, UUID> objectIds) {
        limit(entries, BoardValidation.MAX_WALLS_PER_MAP, "walls");
        long lines = 0;
        Map<UUID, UUID> curves = new HashMap<>();
        Map<UUID, UUID> ids = new HashMap<>();
        for (WallEntry entry : entries) {
            if (entry.kind() == null) {
                throw Errors.badRequest("Wall kind is required");
            }
            BoardValidation.requireWallLine(entry.kind(), entry.x1(), entry.y1(), entry.bends(), entry.x2(),
                    entry.y2());
            lines += 1 + (entry.bends() == null ? 0 : entry.bends().size() / 2);
            if (lines > BoardValidation.MAX_WALLS_PER_MAP) {
                throw Errors.badRequest("The walls of a map can have at most " + BoardValidation.MAX_WALLS_PER_MAP
                        + " straight lines");
            }
            String color = entry.color() == null ? null : BoardValidation.wallColor(entry.color(), "Wall color");
            // Kept to two decimals, as the board keeps the walls drawn on it.
            Wall wall = new Wall(sessionId, mapId, BoardValidation.round(entry.x1()), BoardValidation.round(entry.y1()),
                    BoardValidation.round(entry.x2()), BoardValidation.round(entry.y2()), entry.kind());
            wall.bendAt(BoardValidation.rounded(entry.bends()));
            wall.setCurveId(entry.curveId() == null ? null
                    : curves.computeIfAbsent(entry.curveId(), id -> UUID.randomUUID()));
            wall.setDoorOpen(entry.doorOpen());
            wall.setRevealed(entry.revealed());
            wall.setColor(color);
            wall.setThickness(entry.thickness() == null ? WallThickness.THIN : entry.thickness());
            wall.setCap(entry.cap() == null ? WallCap.ROUND : entry.cap());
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
            BoardValidation.requireStrokeWidth(entry.width());
            PointValues.requireStroke(entry.points());
            Stroke stroke = new Stroke(sessionId, mapId, entry.color(), entry.width(),
                    PointValues.stored(entry.points()), entry.playerDrawn());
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
            BoardValidation.requireRotation(entry.rotation());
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
            object.setLight(object.isDarkness() ? null : BoardValidation.objectLight(entry.light()));
            object.setOpacity(entry.opacity() == null ? 1 : BoardValidation.opacity(entry.opacity()));
            object.setCreatedAt(createdAt(entry.createdAt()));
            object.setStairs(tags.fitting(mapId, object.getId(), StairsTags.checked(entry.stairs())).stairs());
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
        byte[] dim = entry.dim() == null ? null : decode(entry.dim(), MAX_FOG_BITMAP_BYTES);
        byte[] seenWalls = SeenWalls.fromBytes(decode(entry.seenWalls(), MAX_FOG_BYTES)).renamed(wallIds).toBytes();
        fogStates.save(new FogState(mapId, visible, explored, dim == null ? null : both(dim, visible), seenWalls));
    }

    private static @Nullable UUID imageId(@Nullable UUID archived, Map<UUID, UUID> imageIds) {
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

    private static Instant createdAt(@Nullable Instant archived) {
        return archived == null ? Instant.now() : archived;
    }

    /** The bits set in both. */
    private static byte[] both(byte[] a, byte[] b) {
        BitSet bits = BitSet.valueOf(a);
        bits.and(BitSet.valueOf(b));
        return bits.toByteArray();
    }

    private static String base64(byte[] data) {
        return Base64.getEncoder().encodeToString(data);
    }

    private static byte[] decode(@Nullable String value, int max) {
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
