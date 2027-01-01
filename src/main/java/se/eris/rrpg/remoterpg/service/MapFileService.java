package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.MapKind;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.dto.TravelDto;
import se.eris.rrpg.remoterpg.dto.BackgroundDesignDto;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.FloorEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.ImageEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.MapEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.ObjectEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.TokenEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.TokenStateEntry;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.MapFile;
import se.eris.rrpg.remoterpg.repository.CampaignStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.time.Instant;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Exports a map as a file, a ZIP archive with a {@value #MAP_FILE} ({@link MapFile}) and the pictures it uses, and imports
 * such a file as a new map of a campaign. The file holds everything on the map, also what is hidden from the players, but
 * its tokens only as asked for, and never sheets, owners or the fog's exploration.
 */
@Service
public class MapFileService {

    static final String MAP_FILE = "map.json";
    static final String MAP_FILE_JSON5 = "map.json5";

    private final BoardAccess access;
    private final GameMapRepository maps;
    private final StoredImageRepository images;
    private final CampaignStates campaignStates;
    private final CampaignStateRepository states;
    private final CharacterSheets characterSheets;
    private final FogService fog;
    private final MapArchive archive;
    private final JsonMapper json;
    private final JsonMapper json5;

    MapFileService(BoardAccess access, GameMapRepository maps,
                   StoredImageRepository images, CampaignStates campaignStates, CampaignStateRepository states,
                   CharacterSheets characterSheets, FogService fog, MapArchive archive, JsonMapper json) {
        this.fog = fog;
        this.access = access;
        this.maps = maps;
        this.images = images;
        this.campaignStates = campaignStates;
        this.states = states;
        this.characterSheets = characterSheets;
        this.archive = archive;
        this.json = json;
        this.json5 = Json5.reader(json);
    }

    /** The map's name, for its file's, once the caller may export it (GM only). */
    @Transactional(readOnly = true)
    public String exportName(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        return access.gmAnyMap(actor, sessionId, mapId).getName();
    }

    /** A file name for a map called {@code name}. */
    public static String fileName(String name) {
        return Zips.fileName(name, "map", ".rrpgmap.zip");
    }

    /**
     * GM only: writes the map's file to {@code out}, which is left open, with its NPCs and PCs as asked for; a travel
     * map's without those in its parties, who are the campaign's.
     */
    @Transactional(readOnly = true)
    public void export(ParticipantPrincipal actor, UUID sessionId, UUID mapId, boolean npcs, boolean pcs,
                       OutputStream out) throws IOException {
        GameMap map = access.gmAnyMap(actor, sessionId, mapId);
        Map<UUID, String> stateNames = campaignStates.list(sessionId).stream()
                .collect(Collectors.toMap(CampaignStateDto::id, CampaignStateDto::name));
        MapEntry all = archive.entry(map, stateNames);
        MapEntry entry = all.fresh(all.tokens().stream()
                .filter(token -> !map.isTravel() && (token.type() == TokenType.PC ? pcs : npcs))
                .map(token -> token.fresh(token.states(), false))
                .toList());
        Set<UUID> used = imagesOf(entry);
        List<ImageEntry> imageEntries = images.describeBySessionId(sessionId).stream()
                .filter(image -> used.contains(image.id()))
                .map(MapArchive::imageEntry)
                .toList();

        ZipOutputStream zip = new ZipOutputStream(out);
        zip.putNextEntry(new ZipEntry(MAP_FILE));
        zip.write(json.writerWithDefaultPrettyPrinter().writeValueAsBytes(
                new MapFile(MapFile.FORMAT, MapFile.VERSION, Instant.now(), entry, imageEntries)));
        zip.closeEntry();
        archive.writeImages(imageEntries, zip);
        zip.finish();
    }

    /**
     * The pictures of the map, its objects, its floors, its tokens, the one made from its background design, and the one a
     * travel map is painted over.
     */
    private static @NonNull Set<UUID> imagesOf(MapEntry map) {
        return Stream.of(Stream.ofNullable(map.mapImageId()),
                        Stream.ofNullable(map.backgroundDesign()).map(BackgroundDesignDto::imageId),
                        Stream.ofNullable(map.travel()).map(TravelDto::picture).filter(Objects::nonNull)
                                .map(TravelPicture::imageId),
                        map.tokens().stream().map(TokenEntry::imageId),
                        map.objects().stream().map(ObjectEntry::imageId),
                        map.objects().stream().map(ObjectEntry::overheadImageId),
                        map.floors().stream().map(FloorEntry::imageId))
                .flatMap(Function.identity())
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
    }

    /**
     * GM only: adds the map in the file to the campaign, all or nothing, as its last one and hidden from the players; the
     * event tells the GMs. Its tokens become characters of their own, without sheets, the NPCs hidden; a token loses the
     * states the campaign does not have.
     */
    @Transactional
    public BoardEvent importMap(ParticipantPrincipal actor, UUID sessionId, InputStream in) {
        Authorization.requireGm(actor, sessionId);
        return ArchiveFile.with(in, "map file", MAP_FILE, MAP_FILE_JSON5, file -> importMap(sessionId, file));
    }

    private BoardEvent importMap(UUID sessionId, ArchiveFile file) {
        MapFile read = parse(file);
        int sortOrder = MapService.nextSortOrder(maps.findBySessionIdOrderBySortOrder(sessionId));

        Map<String, CampaignState> known = states.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(CampaignState::getName, Function.identity(), (a, _) -> a));
        boolean acting = Boolean.TRUE.equals(read.map().turnsEnabled())
                && Boolean.TRUE.equals(read.map().statesEnabled());
        MapEntry entry = read.map().fresh(ArchiveFile.listOf(read.map().kind() == MapKind.TRAVEL ? null
                : read.map().tokens()).stream()
                .map(token -> token == null ? null : fresh(token, known, acting))
                .toList());
        Map<UUID, UUID> imageIds = archive.importImages(sessionId, ArchiveFile.listOf(read.images()), file, true);
        Map<UUID, String> descriptions = new LinkedHashMap<>();
        UUID mapId = archive.importMap(sessionId, sortOrder, entry, imageIds, new HashMap<>(), descriptions, known);
        descriptions.forEach((characterId, description) ->
                characterSheets.describe(sessionId, characterId, description));
        fog.autoRecalculate(mapId);
        return BoardEvent.mapImported(MapDto.from(maps.findById(mapId).orElseThrow()));
    }

    /** The token in the states the campaign has; one whose state does not let it act has acted, if turns are tracked. */
    private static TokenEntry fresh(TokenEntry token, Map<String, CampaignState> known, boolean acting) {
        List<TokenStateEntry> states = ArchiveFile.listOf(token.states()).stream()
                .filter(state -> state != null && known.containsKey(state.name()))
                .toList();
        return token.fresh(states, acting && states.stream().anyMatch(state -> !known.get(state.name()).isMayAct()));
    }

    private MapFile parse(ArchiveFile file) {
        JsonSize.CAMPAIGN.require(json5, file.main(), file.mainName());
        MapFile read;
        try {
            read = json5.readValue(file.main(), MapFile.class);
        } catch (JacksonException e) {
            throw Errors.badRequest(file.mainName() + " is not valid: " + e.getOriginalMessage());
        }
        if (read == null || !MapFile.FORMAT.equals(read.format()) || read.map() == null) {
            throw Errors.badRequest("The file is not a map file");
        }
        if (read.version() == null || read.version() < 1 || read.version() > MapFile.VERSION) {
            throw Errors.badRequest("This map was exported by a newer version of RemoteRPG");
        }
        return read;
    }
}
