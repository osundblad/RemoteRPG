package se.eris.rrpg.remoterpg.service;

import jakarta.persistence.EntityManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.AreaDto;
import se.eris.rrpg.remoterpg.dto.CampaignArchive;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.FogEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.GearEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.ImageEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.MapEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.NoteEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.ObjectEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.StrokeEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.TokenEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.WallEntry;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.StateEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.SheetEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.SkillEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.StatEntry;
import se.eris.rrpg.remoterpg.dto.CampaignSkillDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.HitLocationEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.HitPointsEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.TableEntry;
import se.eris.rrpg.remoterpg.dto.HitLocationDto;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.TokenStateEntry;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.fog.SeenWalls;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

/**
 * Exports a campaign as a ZIP archive and imports such an archive as a new campaign. The archive holds a
 * {@value #CAMPAIGN_FILE} ({@link CampaignArchive}) and every image as a file under {@code images/}. Images are
 * stored uncompressed: they are compressed already. An import reads the campaign file as JSON5, and also from a
 * {@value #CAMPAIGN_FILE_JSON5} instead.
 *
 * <p>An import never merges into an existing campaign. Everything gets new ids, the importing game master becomes
 * the only participant, and every value is checked against the same limits as when it is edited on the board.
 */
@Service
@Transactional
public class ArchiveService {

    static final String CAMPAIGN_FILE = "campaign.json";
    static final String CAMPAIGN_FILE_JSON5 = "campaign.json5";
    static final long MAX_CAMPAIGN_BYTES = 50L * 1024 * 1024;
    static final long MAX_IMAGE_BYTES = 100L * 1024 * 1024;
    /** Unpacked size of all entries together, so a small archive cannot unpack to fill the memory. */
    static final long MAX_TOTAL_BYTES = 500L * 1024 * 1024;
    static final int MAX_FILES = 2_000;
    /** The fog bitmaps are at most {@code FogGrid.MAX_CELLS} bits; the fields of vision are larger. */
    private static final int MAX_FOG_BITMAP_BYTES = 64 * 1024;
    private static final int MAX_FOG_BYTES = 4 * 1024 * 1024;
    private static final int MAX_SESSION_NAME = SessionService.MAX_NAME_LENGTH;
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
    private final MapObjectRepository objects;
    private final StoredImageRepository images;
    private final FogStateRepository fogStates;
    private final CampaignStates campaignStates;
    private final HitLocations hitLocations;
    private final CampaignStats campaignStats;
    private final CampaignSkills campaignSkills;
    private final CampaignGears campaignGears;
    private final CharacterSheets characterSheets;
    private final SheetArchive sheetArchive;
    private final SheetLayouts sheetLayouts;
    private final EntityManager entityManager;
    private final JsonMapper json;
    private final JsonMapper json5;
    /** The campaign's tokens as last saved, and their characters' descriptions. */
    private final TokenCache tokenCache;

    public ArchiveService(SessionService sessionService, GameSessionRepository sessions,
                          ParticipantRepository participants, GameMapRepository maps, TokenRepository tokens,
                          WallRepository walls, StrokeRepository strokes, NoteRepository notes,
                          MapObjectRepository objects, StoredImageRepository images, FogStateRepository fogStates,
                          CampaignStates campaignStates, HitLocations hitLocations, CampaignStats campaignStats,
                          CharacterSheets characterSheets, SheetArchive sheetArchive,
                          CampaignSkills campaignSkills, CampaignGears campaignGears,
                          EntityManager entityManager, JsonMapper json, SheetLayouts sheetLayouts,
            TokenCache tokenCache) {
        this.tokenCache = tokenCache;
        this.sheetLayouts = sheetLayouts;
        this.campaignGears = campaignGears;
        this.campaignSkills = campaignSkills;
        this.campaignStates = campaignStates;
        this.campaignStats = campaignStats;
        this.characterSheets = characterSheets;
        this.sheetArchive = sheetArchive;
        this.hitLocations = hitLocations;
        this.objects = objects;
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
        this.json5 = Json5.reader(json);
    }

    // ---- export ----

    private static HitPointsEntry hitPointsEntry(HitPointsDto hitPoints) {
        return new HitPointsEntry(hitPoints.enabled(), hitPoints.totalHpUsed(), hitPoints.hitLocationsUsed(), null,
                null, hitPoints.locationsReduceTotal(), null, hitPoints.armorEnabled(),
                hitPoints.tables().stream()
                        .map(t -> new TableEntry(t.name(), t.die(), t.locations().stream()
                                .map(l -> new HitLocationEntry(l.name(), l.rollFrom(), l.rollTo(), l.box(),
                                        l.number()))
                                .toList(), t.totalBox(), t.rollBox()))
                        .toList(), hitPoints.hitRollsInLog());
    }

    /** The library's gear ({@code weapons} false) or weapons, as an archive writes them. */
    private List<GearEntry> gearEntries(UUID sessionId, boolean weapons) {
        Map<UUID, String> abbreviations = campaignStats.list(sessionId).stream()
                .collect(Collectors.toMap(CampaignStatDto::id, CampaignStatDto::abbreviation));
        return campaignGears.list(sessionId).stream()
                .filter(g -> g.weapon() == weapons)
                .map(g -> SheetArchive.gearEntry(CampaignGears.toFile(g.name(), null, g.effects(), abbreviations,
                        g.weaponStats())))
                .toList();
    }

    /** The name of the campaign about to be exported, for a caller who has checked who may export it. */
    @Transactional(readOnly = true)
    public String exportName(UUID sessionId) {
        return session(sessionId).getName();
    }

    /** A file name for the archive of a campaign called {@code name}. */
    public static String fileName(String name) {
        String safe = name.replaceAll("[^\\p{L}\\p{N} _-]+", "_").strip();
        return (safe.isEmpty() ? "campaign" : safe) + ".rrpg.zip";
    }

    /** The archive's stat abbreviations (the defaults' when it has none). */
    private static Set<String> abbreviations(CampaignArchive archive) {
        return (archive.stats() == null
                ? CampaignStats.DEFAULTS.stream().map(CampaignStatDto::abbreviation)
                : archive.stats().stream().filter(Objects::nonNull).map(StatEntry::abbreviation).filter(Objects::nonNull)
                        .map(String::trim))
                .collect(Collectors.toSet());
    }

    /** The archive's sheet fields, checked as the GM's are (none in older archives). */
    private static List<SheetField> fields(CampaignArchive archive) {
        try {
            return SheetFields.checked(listOf(archive.fields()), abbreviations(archive));
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("Sheet fields: " + e.getMessage());
        }
    }

    /** The archive's derived values, checked against its stats (the defaults when it has none) and sheet fields. */
    private static List<DerivedValue> derivedValues(CampaignArchive archive) {
        List<DerivedValue> derived = listOf(archive.derivedValues());
        if (derived.isEmpty()) {
            return List.of();
        }
        Set<String> abbreviations = new java.util.HashSet<>(abbreviations(archive));
        abbreviations.addAll(SheetFields.keys(fields(archive)));
        try {
            // the tables project stays behind: the GM links one again
            DerivedValues.validate(derived, abbreviations, DerivedValues.ANY_TABLE);
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("Derived values: " + e.getMessage());
        }
        return DerivedValues.cleaned(derived);
    }

    /** Writes the campaign's archive to {@code out}, which is left open, for a caller who has checked who may. */
    @Transactional(readOnly = true)
    public void export(UUID sessionId, OutputStream out) throws IOException {
        GameSession session = session(sessionId);
        List<ImageEntry> imageEntries = images.describeBySessionId(sessionId).stream()
                .map(ArchiveService::imageEntry)
                .toList();
        List<CampaignStateDto> stateList = campaignStates.list(sessionId);
        Map<UUID, String> stateNames = stateList.stream()
                .collect(Collectors.toMap(CampaignStateDto::id, CampaignStateDto::name));
        List<MapEntry> mapEntries = maps.findBySessionIdOrderBySortOrder(sessionId).stream()
                .map(map -> mapEntry(map, stateNames))
                .toList();
        CampaignRules rules = session.getRules();
        CampaignArchive archive = new CampaignArchive(CampaignArchive.FORMAT_VERSION, Instant.now(),
                session.getName(), rules.playersMoveAnyPc(), rules.playersAddTokens(), rules.playersDraw(),
                rules.doorThickness(), session.getCreatedAt(), imageEntries, mapEntries,
                stateList.stream().map(s -> new StateEntry(s.name(), s.icon(), s.hasDuration(), s.mayAct())).toList(),
                hitPointsEntry(hitLocations.get(sessionId)),
                campaignStats.list(sessionId).stream().map(s -> new StatEntry(s.name(), s.abbreviation())).toList(),
                sheetArchive.archived(sessionId),
                campaignSkills.list(sessionId).stream().map(s -> new SkillEntry(s.name(), s.group())).toList(),
                rules.trackExperience(),
                rules.statModifierStyle(),
                gearEntries(sessionId, false),
                gearEntries(sessionId, true),
                rules.derivedValues(),
                sheetLayouts.get(sessionId).full(),
                sheetLayouts.get(sessionId).panel(),
                rules.fields().isEmpty() ? null : rules.fields());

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
        return new ImageEntry(image.id(), image.name(), image.folder(), image.type(), image.contentType(),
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

    private MapEntry mapEntry(GameMap map, Map<UUID, String> stateNames) {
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
                                .toList()))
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
                                base64(f.getSeenWalls()), base64(f.getSight())))
                        .orElse(null),
                objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).stream()
                        .map(o -> new ObjectEntry(o.getName(), o.getImageId(), o.getX(), o.getY(), o.getWidth(),
                                o.getHeight(), o.getRotation(), o.isPlayersCanMove(), o.isRevealed(),
                                o.getCreatedAt(), o.isBlocksVision(), o.isRound(), o.getColor(), o.getDescription(),
                                o.getVisionLimit(), o.getOpacity(), o.getOverheadImageId(), o.getId(), o.isLocked()))
                        .toList(),
                map.getBackgroundColor(),
                map.getDefaultVisionRadius(),
                map.isTurnsEnabled(),
                map.getTurn(),
                map.isStatesEnabled(),
                map.isStateTurnsGmOnly(),
                AreaDto.from(map.getPcArea()),
                AreaDto.from(map.getNpcArea()),
                AreaDto.from(map.getObjectArea()));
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
     * A new campaign from an archive, with a game master called {@code gmName}; a signed-in {@code userId} owns it and
     * is that GM. For a caller who has checked who may import.
     */
    public SessionInfo importArchive(InputStream in, String gmName, UUID userId) {
        // The archive goes to a file first and its pictures are read one at a time, so an import holds at most one
        // picture in memory, not the whole unpacked archive.
        Path file = null;
        try {
            file = Files.createTempFile("rrpg-import-", ".zip");
            Files.copy(in, file, StandardCopyOption.REPLACE_EXISTING);
            try (Contents contents = read(file)) {
                return importArchive(contents, gmName, userId);
            }
        } catch (IOException e) {
            throw Errors.badRequest("Could not read the archive");
        } finally {
            if (file != null) {
                try {
                    Files.deleteIfExists(file);
                } catch (IOException ignored) {
                    // a temporary file; the system clears those
                }
            }
        }
    }

    private SessionInfo importArchive(Contents contents, String gmName, UUID userId) {
        CampaignArchive archive = parse(contents.campaignFile(), contents.campaign());
        if (archive.formatVersion() < 1 || archive.formatVersion() > CampaignArchive.FORMAT_VERSION) {
            throw Errors.badRequest("This archive was made by a newer version of RemoteRPG");
        }

        GameSession session = new GameSession(text(archive.name(), MAX_SESSION_NAME, "Campaign name"),
                sessionService.newJoinCode());
        if (archive.doorThickness() < BoardValidation.MIN_DOOR_THICKNESS
                || archive.doorThickness() > BoardValidation.MAX_DOOR_THICKNESS) {
            throw Errors.badRequest("The door thickness must be between " + BoardValidation.MIN_DOOR_THICKNESS + " and "
                    + BoardValidation.MAX_DOOR_THICKNESS + " pixels");
        }
        HitPointsEntry hitPoints = archive.hitPoints();
        boolean hitPointsEnabled = hitPoints != null && hitPoints.enabled();
        session.setRules(new CampaignRules(archive.playersMoveAnyPc(), archive.playersAddTokens(),
                archive.playersDraw(), archive.doorThickness(), hitPointsEnabled,
                hitPoints == null ? null : hitPoints.totalHpUsed(),
                hitPoints == null ? null : hitPoints.hitLocationsUsed(),
                hitPoints == null ? null : hitPoints.locationsReduceTotal(),
                hitPointsEnabled && Boolean.TRUE.equals(hitPoints.armorEnabled()),
                archive.trackExperience(), archive.statModifierStyle(), derivedValues(archive), null,
                hitPoints == null ? null : hitPoints.hitRollsInLog(), fields(archive)));
        List<HitLocationTableDto> tableList = hitLocationTables(hitPoints);
        session.setOwnerUserId(userId);
        sessions.save(session);
        UUID sessionId = session.getId();
        hitLocations.addAll(sessionId, tableList);

        Participant newGm = new Participant(sessionId, gmName, Role.GM);
        newGm.setUserId(userId);
        Participant gm = participants.save(newGm);

        Map<UUID, UUID> imageIds = importImages(sessionId, listOf(archive.images()), contents);
        campaignStats.addAll(sessionId, archive.stats() == null
                ? CampaignStats.DEFAULTS
                : archive.stats().stream()
                        .map(s -> s == null ? null : new CampaignStatDto(null, s.name(), s.abbreviation()))
                        .toList());
        campaignSkills.addAll(sessionId, listOf(archive.skills()).stream()
                .map(s -> s == null ? null : new CampaignSkillDto(null, s.name(), s.group()))
                .toList());
        sheetLayouts.addTo(sessionId, archive.sheetLayout(), archive.sheetPanelLayout(),
                listOf(archive.skills()).stream()
                        .filter(s -> s != null && s.group()).map(s -> s.name().trim()).collect(Collectors.toSet()),
                campaignStats.list(sessionId).stream().map(CampaignStatDto::abbreviation).toList());
        Map<String, UUID> statIds = campaignStats.list(sessionId).stream()
                .collect(Collectors.toMap(campaignStatDto -> campaignStatDto.abbreviation().toLowerCase(Locale.ROOT), CampaignStatDto::id,
                        (a, _) -> a));
        List<GearDto> library = new ArrayList<>(CampaignGears.fromFile(listOf(archive.gear()).stream()
                .map(SheetArchive::gearInput).toList(), statIds, false));
        library.addAll(CampaignGears.fromFile(listOf(archive.weapons()).stream()
                .map(SheetArchive::gearInput).toList(), statIds, false, true));
        campaignGears.addAll(sessionId, library);
        Map<String, CampaignState> states = campaignStates.addAll(sessionId, archive.states() == null
                ? CampaignStates.DEFAULTS
                : archive.states().stream()
                        .map(s -> s == null ? null : new CampaignStateDto(null, s.name(), s.icon(), s.hasDuration(),
                                s.mayAct() != null ? s.mayAct() : !CampaignStates.NO_ACTION_ICONS.contains(s.icon())))
                        .toList());

        List<MapEntry> mapEntries = new ArrayList<>(listOf(archive.maps()));
        if (mapEntries.isEmpty() || mapEntries.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("A campaign needs at least one map");
        }
        if (mapEntries.size() > MapService.MAX_MAPS) {
            throw Errors.badRequest("A campaign can have at most " + MapService.MAX_MAPS + " maps");
        }
        mapEntries.sort(Comparator.comparingInt(MapEntry::sortOrder));
        // Copies of a character live on different maps, so their new character ids are shared across the maps.
        Map<UUID, UUID> characterIds = new HashMap<>();
        Map<UUID, String> descriptions = new LinkedHashMap<>();
        for (int i = 0; i < mapEntries.size(); i++) {
            importMap(sessionId, i, mapEntries.get(i), imageIds, characterIds, descriptions, states);
        }
        tokens.flush();
        Set<UUID> sheeted = new HashSet<>();
        for (SheetEntry sheet : listOf(archive.sheets())) {
            UUID characterId = sheet == null ? null : characterIds.get(sheet.characterId());
            if (characterId != null && sheeted.add(characterId)) {
                sheetArchive.restore(sessionId, characterId, sheet);
            }
        }
        descriptions.forEach((characterId, description) ->
                characterSheets.describe(sessionId, characterId, description));
        characterSheets.refreshWounds(sessionId);
        return SessionService.info(session, gm);
    }

    /**
     * The hit location tables of an archive: the default one when it has no hit points, and a single one called
     * {@value HitPointsDto#DEFAULT_TABLE} when it was made before there could be several.
     */
    private static List<HitLocationTableDto> hitLocationTables(HitPointsEntry hitPoints) {
        if (hitPoints == null) {
            return List.of(HitLocations.DEFAULT_TABLE);
        }
        if (hitPoints.tables() == null) {
            return List.of(new HitLocationTableDto(null, HitPointsDto.DEFAULT_TABLE,
                    hitPoints.die() == null ? HitLocations.DEFAULT_DIE : hitPoints.die(),
                    locationDtos(hitPoints.locations()), hitPoints.totalBox()));
        }
        return hitPoints.tables().stream()
                .map(t -> t == null ? null
                        : new HitLocationTableDto(null, t.name(), t.die(), locationDtos(t.locations()), t.totalBox(),
                                t.rollBox()))
                .toList();
    }

    private static List<HitLocationDto> locationDtos(List<HitLocationEntry> entries) {
        return listOf(entries).stream()
                .map(l -> l == null ? null
                        : new HitLocationDto(null, l.name(), l.rollFrom(), l.rollTo(), l.box(), l.number()))
                .toList();
    }

    /**
     * An archive being imported: its campaign file, read, and its other files, read one at a time when they are needed
     * ({@link #file}). What is read counts towards {@link #MAX_TOTAL_BYTES} unpacked.
     */
    private static final class Contents implements AutoCloseable {
        private final ZipFile zip;
        private final String campaignFile;
        private final byte[] campaign;
        private final Map<String, ZipEntry> files;
        private long total;

        private Contents(ZipFile zip, String campaignFile, byte[] campaign, Map<String, ZipEntry> files, long total) {
            this.zip = zip;
            this.campaignFile = campaignFile;
            this.campaign = campaign;
            this.files = files;
            this.total = total;
        }

        String campaignFile() {
            return campaignFile;
        }

        byte[] campaign() {
            return campaign;
        }

        /** The file of that name in the archive, unpacked; null when there is none. */
        byte[] file(String name) {
            ZipEntry entry = name == null ? null : files.get(name);
            if (entry == null) {
                return null;
            }
            try (InputStream in = zip.getInputStream(entry)) {
                byte[] data = readAtMost(in, MAX_IMAGE_BYTES, name);
                total += data.length;
                if (total > MAX_TOTAL_BYTES) {
                    throw Errors.badRequest("The archive is too large when unpacked");
                }
                return data;
            } catch (ZipException e) {
                throw Errors.badRequest("The file is not a valid campaign archive");
            } catch (IOException e) {
                throw Errors.badRequest("Could not read " + name + " in the archive");
            }
        }

        @Override
        public void close() throws IOException {
            zip.close();
        }
    }

    private static Contents read(Path file) {
        ZipFile zip;
        try {
            zip = new ZipFile(file.toFile(), StandardCharsets.UTF_8);
        } catch (ZipException e) {
            throw Errors.badRequest("The file is not a valid campaign archive");
        } catch (IllegalArgumentException e) {
            // Some JDKs throw this rather than a ZipException for an entry name that is not valid UTF-8.
            throw Errors.badRequest("The archive has a file whose name cannot be read");
        } catch (IOException e) {
            throw Errors.badRequest("Could not read the archive");
        }
        try {
            String campaignFile = null;
            Map<String, ZipEntry> files = new HashMap<>();
            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                if (entry.isDirectory()) {
                    continue;
                }
                if (files.size() >= MAX_FILES) {
                    throw Errors.badRequest("The archive has more than " + MAX_FILES + " files");
                }
                if (CAMPAIGN_FILE.equals(entry.getName()) || CAMPAIGN_FILE_JSON5.equals(entry.getName())) {
                    if (campaignFile != null) {
                        throw Errors.badRequest("The archive has both " + CAMPAIGN_FILE + " and "
                                + CAMPAIGN_FILE_JSON5);
                    }
                    campaignFile = entry.getName();
                } else {
                    files.put(entry.getName(), entry);
                }
            }
            if (campaignFile == null) {
                throw Errors.badRequest("The file is not a campaign archive: " + CAMPAIGN_FILE + " is missing");
            }
            byte[] campaign;
            try (InputStream in = zip.getInputStream(zip.getEntry(campaignFile))) {
                campaign = readAtMost(in, MAX_CAMPAIGN_BYTES, campaignFile);
            }
            return new Contents(zip, campaignFile, campaign, files, campaign.length);
        } catch (IOException | IllegalArgumentException e) {
            closeQuietly(zip);
            throw Errors.badRequest(e instanceof IllegalArgumentException
                    ? "The archive has a file whose name cannot be read"
                    : "The file is not a valid campaign archive");
        } catch (RuntimeException e) {
            closeQuietly(zip);
            throw e;
        }
    }

    private static void closeQuietly(ZipFile zip) {
        try {
            zip.close();
        } catch (IOException ignored) {
            // nothing more to do with it
        }
    }

    static byte[] readAtMost(InputStream in, long max, String name) throws IOException {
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

    private CampaignArchive parse(String campaignFile, byte[] campaign) {
        try {
            CampaignArchive archive = json5.readValue(campaign, CampaignArchive.class);
            if (archive == null) {
                throw Errors.badRequest(campaignFile + " is empty");
            }
            return archive;
        } catch (JacksonException e) {
            throw Errors.badRequest(campaignFile + " is not valid: " + e.getOriginalMessage());
        }
    }

    /** Stores the images and returns their new ids by their ids in the archive. */
    private Map<UUID, UUID> importImages(UUID sessionId, List<ImageEntry> entries, Contents files) {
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
            byte[] data = files.file(entry.file());
            if (data == null || data.length == 0) {
                throw Errors.badRequest("The archive lacks the image file " + entry.file());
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
            StoredImage image = new StoredImage(sessionId, name, entry.type(), contentType, data);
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

    private void importMap(UUID sessionId, int sortOrder, MapEntry entry, Map<UUID, UUID> imageIds,
                           Map<UUID, UUID> characterIds, Map<UUID, String> descriptions,
                           Map<String, CampaignState> states) {
        String name = text(entry.name(), MapService.MAX_NAME_LENGTH, "Map name");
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

        importTokens(sessionId, mapId, listOf(entry.tokens()), imageIds, characterIds, descriptions, states);
        // Objects first, so the walls that belong to them can say which.
        Map<UUID, UUID> objectIds = importObjects(sessionId, mapId, listOf(entry.objects()), imageIds);
        Map<UUID, UUID> wallIds = importWalls(sessionId, mapId, listOf(entry.walls()), objectIds);
        importStrokes(sessionId, mapId, listOf(entry.strokes()));
        importNotes(sessionId, mapId, listOf(entry.notes()));
        if (entry.fog() != null) {
            importFog(mapId, entry.fog(), wallIds);
        }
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
            String label = text(entry.label(), MAX_TOKEN_LABEL, "Token label");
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
            token.setRotation(entry.rotation() == null ? 0 : BoardValidation.rotation(entry.rotation()));
            token.setRevealed(entry.type() == TokenType.PC || !Boolean.FALSE.equals(entry.revealed()));
            token.setActed(Boolean.TRUE.equals(entry.acted()));
            for (TokenStateEntry s : listOf(entry.states())) {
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

    /** Stores the walls and returns their new ids by their ids in the archive, for the fog's seen walls. */
    /** Stores the walls, belonging to the objects they belonged to ({@code objectIds}: archived id to new one). */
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
