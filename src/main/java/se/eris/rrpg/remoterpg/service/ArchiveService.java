package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.Clock;
import se.eris.rrpg.remoterpg.domain.ClockKind;
import se.eris.rrpg.remoterpg.domain.Handout;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.Distances;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.dto.CampaignArchive;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.GearEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.CreatureEntry;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.ClockEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.HandoutEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.ImageEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.MapEntry;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.RollRange;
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
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ClockRepository;
import se.eris.rrpg.remoterpg.repository.HandoutRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.EnumSet;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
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
    private static final int MAX_SESSION_NAME = SessionService.MAX_NAME_LENGTH;

    private final SessionService sessionService;
    private final Users users;
    private final GameSessionRepository sessions;
    private final ParticipantRepository participants;
    private final GameMapRepository maps;
    private final StoredImageRepository images;
    private final MapArchive mapArchive;
    private final CampaignStates campaignStates;
    private final HitLocations hitLocations;
    private final CampaignStats campaignStats;
    private final CampaignSkills campaignSkills;
    private final CampaignGears campaignGears;
    private final CharacterSheets characterSheets;
    private final SheetArchive sheetArchive;
    private final SheetLayouts sheetLayouts;
    private final HandoutRepository handouts;
    private final ClockRepository clocks;
    private final CampaignCreatures campaignCreatures;
    private final JsonMapper json;
    private final JsonMapper json5;

    ArchiveService(SessionService sessionService, Users users, GameSessionRepository sessions,
                   ParticipantRepository participants, GameMapRepository maps,
                   StoredImageRepository images, MapArchive mapArchive,
                   CampaignStates campaignStates, HitLocations hitLocations, CampaignStats campaignStats,
                   CharacterSheets characterSheets, SheetArchive sheetArchive,
                   CampaignSkills campaignSkills, CampaignGears campaignGears,
                   JsonMapper json, SheetLayouts sheetLayouts, HandoutRepository handouts,
                   CampaignCreatures campaignCreatures, ClockRepository clocks) {
        this.mapArchive = mapArchive;
        this.clocks = clocks;
        this.campaignCreatures = campaignCreatures;
        this.handouts = handouts;
        this.sheetLayouts = sheetLayouts;
        this.campaignGears = campaignGears;
        this.campaignSkills = campaignSkills;
        this.campaignStates = campaignStates;
        this.campaignStats = campaignStats;
        this.characterSheets = characterSheets;
        this.sheetArchive = sheetArchive;
        this.hitLocations = hitLocations;
        this.sessionService = sessionService;
        this.users = users;
        this.sessions = sessions;
        this.participants = participants;
        this.maps = maps;
        this.images = images;
        this.json = json;
        this.json5 = Json5.reader(json);
    }

    // ---- export ----

    private static @NonNull HitPointsEntry hitPointsEntry(HitPointsDto hitPoints) {
        return new HitPointsEntry(hitPoints.enabled(), hitPoints.totalHpUsed(), hitPoints.hitLocationsUsed(), null,
                null, hitPoints.locationsReduceTotal(), null, hitPoints.armorEnabled(),
                hitPoints.tables().stream()
                        .map(t -> new TableEntry(t.name(), null, t.rolls(), t.locations().stream()
                                .map(l -> new HitLocationEntry(l.name(), null, null, l.rolls(), l.box(),
                                        l.number()))
                                .toList(), t.totalBox(), t.rollBox()))
                        .toList(), hitPoints.hitRollsInLog());
    }

    /** The library's gear ({@code weapons} false) or weapons, as an archive writes them. */
    private @NonNull List<GearEntry> gearEntries(UUID sessionId, boolean weapons) {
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
        return sessions.require(sessionId).getName();
    }

    /** A file name for the archive of a campaign called {@code name}. */
    public static String fileName(String name) {
        return Zips.fileName(name, "campaign", ".rrpg.zip");
    }

    /** The archive's stat abbreviations (the defaults' when it has none). */
    private static @NonNull Set<String> abbreviations(CampaignArchive archive) {
        return (archive.stats() == null
                ? CampaignStats.DEFAULTS.stream().map(CampaignStatDto::abbreviation)
                : archive.stats().stream().filter(Objects::nonNull).map(StatEntry::abbreviation).filter(Objects::nonNull)
                        .map(String::trim))
                .collect(Collectors.toSet());
    }

    /** The archive's attributes, checked as the GM's are (none in older archives). */
    private static List<SheetField> fields(CampaignArchive archive) {
        try {
            return SheetFields.checked(ArchiveFile.listOf(archive.fields()), abbreviations(archive));
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("Attributes: " + e.getMessage());
        }
    }

    /**
     * The archive's initiative rules, checked against its stats (the defaults when it has none), attributes and
     * derived values; null when the campaign did not use initiative.
     */
    private static @Nullable InitiativeRules initiative(CampaignArchive archive) {
        InitiativeRules rules = archive.initiative();
        if (rules == null) {
            return null;
        }
        try {
            InitiativeRolls.validate(rules, readableNames(archive));
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("Initiative: " + e.getMessage());
        }
        return rules;
    }

    /** The archive's distances, the defaults when it has none (made before the ruler); a wrong scale is refused. */
    private static Distances distances(CampaignArchive archive) {
        Distances distances = archive.distances() == null ? Distances.DEFAULT : archive.distances();
        BoardValidation.requireScale(distances.square());
        return distances;
    }

    /**
     * The archive's test rules, checked against its stats (the defaults when it has none), attributes and derived
     * values; the defaults when it has none.
     */
    private static TestRules tests(CampaignArchive archive) {
        TestRules rules = archive.tests() == null ? TestRules.DEFAULT : archive.tests();
        try {
            SheetTests.validate(rules, readableNames(archive));
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("Tests: " + e.getMessage());
        }
        return rules;
    }

    /** The archive's rests, checked as the GM's are (the one rest "Rest" in older archives). */
    private static List<Rest> rests(CampaignArchive archive) {
        try {
            return SheetResources.checkedRests(archive.rests());
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("Rests: " + e.getMessage());
        }
    }

    /** The archive's resources, checked as the GM's are against its rests, stats and attributes (none in older ones). */
    private static List<Resource> resources(CampaignArchive archive) {
        Set<String> readable = new HashSet<>(abbreviations(archive));
        readable.addAll(SheetFields.keys(fields(archive)));
        try {
            return SheetResources.checked(ArchiveFile.listOf(archive.resources()), rests(archive), readable);
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("Resources: " + e.getMessage());
        }
    }

    /** What the archive's sheet formulas may read: its stats, its attributes and its derived values. */
    private static Set<String> readableNames(CampaignArchive archive) {
        Set<String> readable = new HashSet<>(abbreviations(archive));
        readable.addAll(SheetFields.keys(fields(archive)));
        return SheetFormulas.names(readable, derivedValues(archive).stream().map(DerivedValue::name).toList());
    }

    /** The archive's derived values, checked against its stats (the defaults when it has none) and attributes. */
    private static List<DerivedValue> derivedValues(CampaignArchive archive) {
        List<DerivedValue> derived = ArchiveFile.listOf(archive.derivedValues());
        if (derived.isEmpty()) {
            return List.of();
        }
        Set<String> abbreviations = new HashSet<>(abbreviations(archive));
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
        GameSession session = sessions.require(sessionId);
        List<ImageEntry> imageEntries = images.describeBySessionId(sessionId).stream()
                .map(MapArchive::imageEntry)
                .toList();
        List<CampaignStateDto> stateList = campaignStates.list(sessionId);
        Map<UUID, String> stateNames = stateList.stream()
                .collect(Collectors.toMap(CampaignStateDto::id, CampaignStateDto::name));
        List<MapEntry> mapEntries = maps.findBySessionIdOrderBySortOrder(sessionId).stream()
                .map(map -> mapArchive.entry(map, stateNames))
                .toList();
        CampaignRules rules = session.getRules();
        CampaignArchive archive = new CampaignArchive(CampaignArchive.FORMAT_VERSION, Instant.now(),
                session.getName(), rules.playersMoveAnyPc(), rules.playersAddTokens(), rules.playersDraw(),
                rules.doorThickness(), session.getCreatedAt(), imageEntries, mapEntries,
                stateList.stream().map(s -> new StateEntry(s.name(), s.icon(), s.hasDuration(), s.mayAct(),
                        s.countsAt())).toList(),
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
                rules.fields().isEmpty() ? null : rules.fields(),
                rules.initiative(),
                rules.mediumWallThickness(),
                rules.thickWallThickness(),
                rules.campaignImageId(),
                rules.tests(),
                rules.distances(),
                handouts.findBySessionId(sessionId).stream()
                        .map(h -> new HandoutEntry(h.getTitle(), h.getPlayerText(), h.getGmText(), h.getImageId(),
                                h.isRevealed(), h.isToAll(), h.getShownAt(), h.getCreatedAt(), h.getRecapOf()))
                        .toList(),
                campaignCreatures.list(sessionId).stream()
                        .map(c -> new CreatureEntry(c.name(), c.form(), c.description(), c.size(), c.color(),
                                c.imageId(), c.source()))
                        .toList(),
                rules.resources().isEmpty() ? null : rules.resources(),
                rules.rests(),
                rules.safetyCard(),
                clocks.findBySessionId(sessionId).stream()
                        .map(c -> new ClockEntry(c.getName(), c.getSegments(), c.getFilled(), c.getKind(),
                                c.isShown(), c.isPinned(), c.isPlayersFill(), c.getCreatedAt()))
                        .toList(),
                session.getTime().withoutWaiting(),
                rules.tools().stream().map(Enum::name).toList());

        ZipOutputStream zip = new ZipOutputStream(out);
        zip.putNextEntry(new ZipEntry(CAMPAIGN_FILE));
        zip.write(json.writerWithDefaultPrettyPrinter().writeValueAsBytes(archive));
        zip.closeEntry();
        mapArchive.writeImages(imageEntries, zip);
        zip.finish();
    }

    // ---- import ----

    /**
     * Whether {@code in} is a campaign archive, a ZIP archive with a {@value #CAMPAIGN_FILE} (or
     * {@value #CAMPAIGN_FILE_JSON5}) at its top, rather than, say, a map file; judged without unpacking it.
     */
    public static boolean isCampaignArchive(InputStream in) {
        return ArchiveFile.holds(in, CAMPAIGN_FILE, CAMPAIGN_FILE_JSON5);
    }

    /**
     * A new campaign from an archive, with a game master called {@code gmName}; a signed-in {@code userId} owns it and
     * is that GM, under their display name. For a caller who has checked who may import.
     */
    public SessionInfo importArchive(InputStream in, String gmName, UUID userId) {
        return ArchiveFile.with(in, "campaign archive", CAMPAIGN_FILE, CAMPAIGN_FILE_JSON5,
                contents -> importArchive(contents, gmName, userId));
    }

    private SessionInfo importArchive(ArchiveFile contents, String gmName, UUID userId) {
        CampaignArchive archive = parse(contents.mainName(), contents.main());
        if (archive.formatVersion() < 1 || archive.formatVersion() > CampaignArchive.FORMAT_VERSION) {
            throw Errors.badRequest("This archive was made by a newer version of RemoteRPG");
        }
        GameSession session = newSession(archive, userId);
        UUID sessionId = session.getId();

        Participant newGm = new Participant(sessionId, gmName, Role.GM);
        newGm.setUserId(userId);
        Participant gm = participants.save(newGm);

        Map<UUID, UUID> imageIds = mapArchive.importImages(sessionId, ArchiveFile.listOf(archive.images()), contents,
                false);
        // The campaign's picture, once its image has its new id; one the archive does not hold is left out.
        UUID campaignImageId = archive.campaignImageId() == null ? null : imageIds.get(archive.campaignImageId());
        if (campaignImageId != null) {
            session.setRules(session.getRules().withCampaignImageId(campaignImageId));
            sessions.save(session);
        }
        Map<String, CampaignState> states = importLists(sessionId, archive);
        importHandouts(sessionId, archive, imageIds);
        importClocks(sessionId, archive);
        importCreatures(sessionId, archive, imageIds);
        // Copies of a character live on different maps, so their new character ids are shared across the maps.
        Map<UUID, UUID> characterIds = new HashMap<>();
        Map<UUID, String> descriptions = new LinkedHashMap<>();
        importMaps(sessionId, archive, imageIds, characterIds, descriptions, states);
        importSheets(sessionId, archive, characterIds, descriptions);
        characterSheets.refreshWounds(sessionId);
        if (userId != null) {
            // Last, as a new display name of theirs waits from here until the import is saved
            gm.setDisplayName(users.nameForNewPlace(userId).orElseThrow(() -> Errors.notFound("No such user")));
        }
        return SessionService.info(session, gm);
    }

    /**
     * The archive's creature library, with their pictures' new ids (none for a picture the archive does not hold); a
     * creature without a form gets an empty one. The new campaign links to no table project yet, so a form that rolls
     * tables fails to roll until its GM links them (see {@link CampaignCreatures#addAll}).
     */
    private void importCreatures(UUID sessionId, CampaignArchive archive, Map<UUID, UUID> imageIds) {
        campaignCreatures.addAll(sessionId, ArchiveFile.listOf(archive.creatures()).stream()
                .map(entry -> entry == null ? null : new CreatureDto(null, entry.name(),
                        entry.form() == null ? "" : entry.form(), entry.description(), entry.size(), entry.color(),
                        entry.imageId() == null ? null : imageIds.get(entry.imageId()), entry.source()))
                .toList());
    }

    /**
     * The archive's handouts, with their pictures' new ids (none for a picture the archive does not hold). One that was
     * for chosen players comes back hidden, for nobody: the players stayed behind.
     */
    private void importHandouts(UUID sessionId, CampaignArchive archive, Map<UUID, UUID> imageIds) {
        List<HandoutEntry> entries = ArchiveFile.listOf(archive.handouts());
        if (entries.size() > BoardValidation.MAX_HANDOUTS_PER_CAMPAIGN) {
            throw Errors.badRequest("Too many handouts");
        }
        for (HandoutEntry entry : entries) {
            Handout handout = new Handout(UUID.randomUUID(), sessionId, BoardValidation.handoutTitle(entry.title()));
            handout.setPlayerText(BoardValidation.handoutText(entry.playerText()));
            handout.setGmText(BoardValidation.handoutText(entry.gmText()));
            handout.setImageId(entry.imageId() == null ? null : imageIds.get(entry.imageId()));
            handout.setToAll(entry.toAll());
            handout.setRevealed(entry.revealed() && entry.toAll());
            if (entry.shownAt() != null) {
                handout.markShown(entry.shownAt());
            }
            if (entry.createdAt() != null) {
                handout.setCreatedAt(entry.createdAt());
            }
            handout.setRecapOf(entry.recapOf());
            handouts.save(handout);
        }
    }

    /** The archive's clocks, as they were: how many are filled is kept within their segments. */
    private void importClocks(UUID sessionId, CampaignArchive archive) {
        List<ClockEntry> entries = ArchiveFile.listOf(archive.clocks());
        if (entries.size() > BoardValidation.MAX_CLOCKS_PER_CAMPAIGN) {
            throw Errors.badRequest("Too many clocks");
        }
        for (ClockEntry entry : entries) {
            int segments = BoardValidation.clockSegments(entry.segments());
            Clock clock = new Clock(UUID.randomUUID(), sessionId, BoardValidation.clockName(entry.name()), segments,
                    entry.kind() == null ? ClockKind.DANGER : entry.kind(), entry.shown());
            clock.setFilled(Math.clamp(entry.filled(), 0, segments));
            clock.setPinned(entry.pinned());
            clock.setPlayersFill(entry.playersFill());
            if (entry.createdAt() != null) {
                clock.setCreatedAt(entry.createdAt());
            }
            clocks.save(clock);
        }
    }

    /** The archive's campaign with its rules and hit location tables, owned by {@code userId} (null: nobody). */
    private GameSession newSession(CampaignArchive archive, UUID userId) {
        GameSession session = new GameSession(BoardValidation.name(archive.name(), MAX_SESSION_NAME, "Campaign name"),
                sessionService.newJoinCode());
        BoardValidation.requireDoorThickness(archive.doorThickness());
        // Archives made before walls had a thickness have none: the defaults.
        if (archive.mediumWallThickness() != null) {
            BoardValidation.requireWallThickness(archive.mediumWallThickness());
        }
        if (archive.thickWallThickness() != null) {
            BoardValidation.requireWallThickness(archive.thickWallThickness());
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
                hitPoints == null ? null : hitPoints.hitRollsInLog(), fields(archive), null, initiative(archive),
                archive.mediumWallThickness(), archive.thickWallThickness(), null, tests(archive),
                distances(archive), null, resources(archive), rests(archive), archive.safetyCard(),
                // Not in the file: a campaign made from it starts with the players free to move.
                null, BoardTool.setOf(BoardTool.named(archive.tools()), BoardTool.WHEN_UNSAID))
                .withToolsOn(contentTools(archive)));
        session.setTime(archive.time() == null ? GameTime.DEFAULT
                : TimeKeeper.checked(archive.time().withoutWaiting()));
        List<HitLocationTableDto> tableList = hitLocationTables(hitPoints);
        session.setOwnerUserId(userId);
        sessions.save(session);
        UUID sessionId = session.getId();
        hitLocations.addAll(sessionId, tableList);
        return session;
    }

    /**
     * The archive's stats, skills, sheet layouts, gear and states (the defaults for stats and states it has none of);
     * returns the states by name, for the tokens in them.
     */
    private Map<String, CampaignState> importLists(UUID sessionId, CampaignArchive archive) {
        campaignStats.addAll(sessionId, archive.stats() == null
                ? CampaignStats.DEFAULTS
                : archive.stats().stream()
                        .map(s -> s == null ? null : new CampaignStatDto(null, s.name(), s.abbreviation()))
                        .toList());
        campaignSkills.addAll(sessionId, ArchiveFile.listOf(archive.skills()).stream()
                .map(s -> s == null ? null : new CampaignSkillDto(null, s.name(), s.group()))
                .toList());
        sheetLayouts.addTo(sessionId, archive.sheetLayout(), archive.sheetPanelLayout(),
                ArchiveFile.listOf(archive.skills()).stream()
                        .filter(s -> s != null && s.group()).map(s -> s.name().trim()).collect(Collectors.toSet()),
                campaignStats.list(sessionId).stream().map(CampaignStatDto::abbreviation).toList());
        Map<String, UUID> statIds = campaignStats.list(sessionId).stream()
                .collect(Collectors.toMap(campaignStatDto -> campaignStatDto.abbreviation().toLowerCase(Locale.ROOT), CampaignStatDto::id,
                        (a, _) -> a));
        List<GearDto> library = new ArrayList<>(CampaignGears.fromFile(ArchiveFile.listOf(archive.gear()).stream()
                .map(SheetArchive::gearInput).toList(), statIds, false));
        library.addAll(CampaignGears.fromFile(ArchiveFile.listOf(archive.weapons()).stream()
                .map(SheetArchive::gearInput).toList(), statIds, false, true));
        campaignGears.addAll(sessionId, library);
        return campaignStates.addAll(sessionId, archive.states() == null
                ? CampaignStates.DEFAULTS
                : archive.states().stream()
                        .map(s -> s == null ? null : new CampaignStateDto(null, s.name(), s.icon(), s.hasDuration(),
                                s.mayAct() != null ? s.mayAct() : !CampaignStates.NO_ACTION_ICONS.contains(s.icon()),
                                s.countsAt()))
                        .toList());
    }

    /** The archive's maps, in their order, with their content; a campaign has at least one, and at most the limit. */
    private void importMaps(UUID sessionId, CampaignArchive archive, Map<UUID, UUID> imageIds,
                            Map<UUID, UUID> characterIds, Map<UUID, String> descriptions,
                            Map<String, CampaignState> states) {
        List<MapEntry> mapEntries = new ArrayList<>(ArchiveFile.listOf(archive.maps()));
        if (mapEntries.isEmpty() || mapEntries.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("A campaign needs at least one map");
        }
        if (mapEntries.size() > MapService.MAX_MAPS) {
            throw MapService.tooManyMaps();
        }

        mapEntries.sort(Comparator.comparingInt(MapEntry::sortOrder));
        Map<UUID, UUID> mapIds = new HashMap<>();
        for (int i = 0; i < mapEntries.size(); i++) {
            mapIds.put(mapEntries.get(i).id(),
                    mapArchive.importMap(sessionId, i, mapEntries.get(i), imageIds, characterIds, descriptions, states));
        }
        mapEntries.forEach(entry -> mapArchive.linkSites(entry, mapIds));
    }

    /**
     * The tools the campaign file's content needs, which a campaign made from it has whatever the file says: Walls for
     * walls, Floors, Notes and Objects for those on its maps, Travel maps, Handouts, Clocks, and Sheet for sheets.
     */
    static Set<BoardTool> contentTools(CampaignArchive archive) {
        EnumSet<BoardTool> tools = EnumSet.noneOf(BoardTool.class);
        for (MapEntry map : ArchiveFile.listOf(archive.maps())) {
            if (map == null) {
                continue;
            }
            addIf(tools, BoardTool.WALLS, map.walls());
            addIf(tools, BoardTool.FLOORS, map.floors());
            addIf(tools, BoardTool.NOTES, map.notes());
            addIf(tools, BoardTool.OBJECTS, map.objects());
            if (map.travel() != null) {
                tools.add(BoardTool.TRAVEL);
            }
        }
        addIf(tools, BoardTool.HANDOUTS, archive.handouts());
        addIf(tools, BoardTool.CLOCKS, archive.clocks());
        addIf(tools, BoardTool.SHEET, archive.sheets());
        return tools;
    }

    private static void addIf(Set<BoardTool> tools, BoardTool tool, @Nullable List<?> content) {
        if (content != null && !content.isEmpty()) {
            tools.add(tool);
        }
    }

    /** The sheets of the characters the maps had, each once, and the characters' descriptions. */
    private void importSheets(UUID sessionId, CampaignArchive archive, Map<UUID, UUID> characterIds,
                              Map<UUID, String> descriptions) {
        Set<UUID> sheeted = new HashSet<>();
        for (SheetEntry sheet : ArchiveFile.listOf(archive.sheets())) {
            UUID characterId = sheet == null ? null : characterIds.get(sheet.characterId());
            if (characterId != null && sheeted.add(characterId)) {
                sheetArchive.restore(sessionId, characterId, sheet);
            }
        }
        descriptions.forEach((characterId, description) ->
                characterSheets.describe(sessionId, characterId, description));
    }

    /**
     * The hit location tables of an archive: the default one when it has no hit points, and a single one called
     * {@value HitPointsDto#DEFAULT_TABLE} when it was made before there could be several. A table (or location) of an
     * archive made before a table could be rolled on in several ways has one hit roll, its die (or its range).
     */
    private static @NonNull List<HitLocationTableDto> hitLocationTables(@Nullable HitPointsEntry hitPoints) {
        if (hitPoints == null) {
            return List.of(HitLocations.DEFAULT_TABLE);
        }
        if (hitPoints.tables() == null) {
            return List.of(new HitLocationTableDto(null, HitPointsDto.DEFAULT_TABLE,
                    HitRoll.only(hitPoints.die() == null ? HitLocations.DEFAULT_DIE : hitPoints.die()),
                    locationDtos(hitPoints.locations()), hitPoints.totalBox()));
        }
        return hitPoints.tables().stream()
                .map(t -> t == null ? null
                        : new HitLocationTableDto(null, t.name(),
                                t.rolls() != null || t.die() == null ? t.rolls() : HitRoll.only(t.die()),
                                locationDtos(t.locations()), t.totalBox(), t.rollBox()))
                .toList();
    }

    private static @NonNull List<HitLocationDto> locationDtos(List<HitLocationEntry> entries) {
        return ArchiveFile.listOf(entries).stream()
                .map(l -> l == null ? null
                        : new HitLocationDto(null, l.name(), rangesOf(l), l.box(), l.number()))
                .toList();
    }

    /** A location's ranges: as the archive has them, or its one range in an archive made before there could be more. */
    private static List<RollRange> rangesOf(HitLocationEntry location) {
        if (location.rolls() != null || location.rollFrom() == null || location.rollTo() == null) {
            return location.rolls();
        }
        return RollRange.only(location.rollFrom(), location.rollTo());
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

    // ---- helpers ----
}
