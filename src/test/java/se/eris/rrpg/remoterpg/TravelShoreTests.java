package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelGrid;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.domain.TravelSiteType;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.ExploreHexesCommand;
import se.eris.rrpg.remoterpg.dto.HideSiteCommand;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveSiteCommand;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.PartyLookCommand;
import se.eris.rrpg.remoterpg.dto.PictureUse;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.TravelDto;
import se.eris.rrpg.remoterpg.dto.TravelHexes;
import se.eris.rrpg.remoterpg.dto.TravelSiteDto;
import se.eris.rrpg.remoterpg.dto.UpdateHandoutCommand;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.HandoutCommands;
import se.eris.rrpg.remoterpg.service.ImageReferences;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapFileService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.SamplePictures;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TravelMaps;
import se.eris.rrpg.remoterpg.service.TravelParties;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The picture the GM paints a travel map over, which hexes are painted, roads along the hexes' sides, and sites at their
 * corners. The players never hear of the picture or of what is painted.
 */
@ApplicationTest
class TravelShoreTests {

    private static final TravelGrid GRID = new TravelGrid(GridShape.HEX_FLAT, 8, 6);
    /** A hex in the middle of the map, with all its neighbors. */
    private static final int MIDDLE = 19;

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    TravelMaps travelMaps;
    @Autowired
    TravelParties travelParties;
    @Autowired
    PlayerFilter filter;
    @Autowired
    MapFileService mapFiles;
    @Autowired
    ArchiveService archives;
    @Autowired
    ImageService images;
    @Autowired
    ImageReferences references;
    @Autowired
    SamplePictures samples;
    @Autowired
    TokenCommands tokens;
    @Autowired
    ObjectCommands objects;
    @Autowired
    HandoutCommands handouts;
    @Autowired
    JsonMapper json;
    @Autowired
    TravelMapRepository lands;
    @Autowired
    TransactionTemplate transactions;

    TestCampaign campaign;
    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID boardId;
    UUID travelId;
    UUID scan;

    /** The sites {@link #save} has added. */
    private final Set<UUID> added = new HashSet<>();

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "Shore", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        player = campaign.player();
        boardId = campaign.mapId();
        scan = store("scan");
        travelId = add(new TravelPicture(scan, 1.5, -20, 30)).mapId();
        maps.setRevealed(gm, sessionId, travelId, new RevealMapCommand(true));
    }

    @Test
    void aNewMapIsPaintedOverItsPicture_ofWhichThePlayersHearNothing() {
        assertThat(land(gm).picture()).isEqualTo(new TravelPicture(scan, 1.5, -20, 30));
        assertThat(land(gm).painted()).containsOnly(0);
        travelMaps.explore(gm, sessionId, travelId, new ExploreHexesCommand(List.of(MIDDLE), true));
        travelParties.setLook(gm, sessionId, travelId, new PartyLookCommand("The Few", null, null));

        assertThat(json.writeValueAsString(board(snapshots, player, sessionId)))
                .doesNotContain(scan.toString(), "\"painted\"", "\"picture\"");
        assertThat(json.writeValueAsString(board(snapshots, gm, sessionId, true)))
                .as("the GM's player view").doesNotContain(scan.toString());
        assertThat(json.writeValueAsString(board(snapshots, gm, sessionId))).contains(scan.toString());
    }

    @Test
    void thePictureIsMovedReplacedAndRemoved_forTheGmsOnly() {
        UUID other = store("other");
        BoardEvent moved = travelMaps.setPicture(gm, sessionId, travelId, new TravelPicture(other, 0.25, 5, -5));

        assertThat(moved.travelChange().picture()).isEqualTo(new TravelPicture(other, 0.25, 5, -5));
        assertThat(filter.forPlayers(moved)).isNull();
        assertThat(land(gm).picture().imageId()).isEqualTo(other);

        BoardEvent removed = travelMaps.setPicture(gm, sessionId, travelId, new TravelPicture(null, 0, 0, 0));
        assertThat(removed.travelChange().picture()).isEqualTo(TravelPicture.NONE);
        assertThat(land(gm).picture()).isNull();
    }

    @ParameterizedTest
    @CsvSource({"0, 0, 0, large or small", "NaN, 0, 0, large or small", "101, 0, 0, large or small",
            "1, 20001, 0, can be moved", "1, 0, -20001, can be moved"})
    void aPictureTooLargeOrTooFarOffIsRefused(double scale, int x, int y, String why) {
        refused(() -> travelMaps.setPicture(gm, sessionId, travelId, new TravelPicture(scan, scale, x, y)),
                HttpStatus.BAD_REQUEST, why);
    }

    @Test
    void onlyTheGmChoosesOne_ofTheCampaigns() {
        TravelPicture unknown = new TravelPicture(UUID.randomUUID(), 1, 0, 0);
        refused(() -> travelMaps.setPicture(gm, sessionId, travelId, unknown), HttpStatus.BAD_REQUEST, "Unknown image");
        refused(() -> add(unknown), HttpStatus.BAD_REQUEST, "Unknown image");
        refused(() -> travelMaps.setPicture(player, sessionId, travelId, new TravelPicture(scan, 1, 0, 0)),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> travelMaps.setPicture(gm, sessionId, boardId, new TravelPicture(scan, 1, 0, 0)),
                HttpStatus.BAD_REQUEST, "only be done on a travel map");
    }

    @Test
    void aPlayerWhoKnowsItsIdIsNotGivenIt_untilSomethingElseShowsIt() {
        assertThat(images.contentType(gm, sessionId, scan)).isEqualTo("image/png");
        refused(() -> images.contentType(player, sessionId, scan), HttpStatus.NOT_FOUND, "Image not found");
        refused(() -> images.bytes(player, sessionId, scan), HttpStatus.NOT_FOUND, "Image not found");

        travelParties.setLook(gm, sessionId, travelId, new PartyLookCommand("The Few", scan, null));
        assertThat(images.contentType(player, sessionId, scan)).isEqualTo("image/png");
    }

    /** What the players do not see does not show it to them; what they do see does. */
    @Test
    void onlyWhatThePlayersSeeShowsItToThem() {
        UUID orc = tokens.addToken(gm, sessionId, boardId,
                Dtos.addToken(TokenType.NPC, "Orc", "", 10, 10, "#00ff00", null, scan)).token().id();
        UUID letter = UUID.randomUUID();
        handouts.add(gm, sessionId, new AddHandoutCommand(letter, "Letter", null, null));
        handouts.update(gm, sessionId, new UpdateHandoutCommand(letter, "Letter", "", "", scan, false, true, null));
        UUID chest = objects.addObject(gm, sessionId, boardId,
                new AddObjectCommand("Chest", scan, 140, 140, 1, 1, false, "#ffffff", null)).object().id();
        assertHidden(scan);

        tokens.setTokenRevealed(gm, sessionId, boardId, new RevealTokenCommand(orc, true));
        assertShown(scan);
        tokens.setTokenRevealed(gm, sessionId, boardId, new RevealTokenCommand(orc, false));
        assertHidden(scan);

        handouts.update(gm, sessionId, new UpdateHandoutCommand(letter, "Letter", "", "", scan, true, true, null));
        assertShown(scan);
        handouts.update(gm, sessionId, new UpdateHandoutCommand(letter, "Letter", "", "", scan, false, true, null));
        assertHidden(scan);

        objects.updateObject(gm, sessionId, boardId, new UpdateObjectCommand(chest, "Chest", scan, 1, 1, false, true,
                false, false, null, null, null, null, null, null, null));
        assertShown(scan);
        maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(false));
        assertHidden(scan);
    }

    @Test
    void aPlayerCannotPutItOnTheirToken_butKeepsAPictureTheirsHas() {
        UUID hero = tokens.addToken(gm, sessionId, boardId, Dtos.addToken(TokenType.PC, "Hero", "", 10, 10, "#0000ff",
                player.participantId(), null)).token().id();

        refused(() -> tokens.updateToken(player, sessionId, boardId,
                new UpdateTokenCommand(hero, "Hero", "#0000ff", scan, null)), HttpStatus.BAD_REQUEST, "Unknown image");
        assertHidden(scan);
        UUID own = upload(player, "own", ImageType.TOKEN);
        tokens.updateToken(player, sessionId, boardId, new UpdateTokenCommand(hero, "Hero", "#0000ff", own, null));

        tokens.updateToken(gm, sessionId, boardId, new UpdateTokenCommand(hero, "Hero", "#0000ff", scan, null));
        tokens.updateToken(player, sessionId, boardId, new UpdateTokenCommand(hero, "Sir", "#0000ff", scan, null));
        assertShown(scan);
    }

    /** What a GM gave their token is the GM's to give again, also right after the player took it off. */
    @Test
    void aPlayerDoesNotPutBackAPictureThatIsNotForTokens() {
        UUID hero = pc("Hero", scan);
        look(player, hero, null);
        assertHidden(scan);

        refused(() -> look(player, hero, scan), HttpStatus.BAD_REQUEST, "Unknown image");
        look(gm, hero, scan);
        assertShown(scan);
    }

    /** Nor while they see it: it is shown with its map, and when the map is hidden again, nothing of theirs shows it. */
    @Test
    void aPlayerDoesNotGiveTheirTokenABackground_whateverShowsIt() {
        UUID hero = pc("Hero", null);
        UUID floor = upload(gm, "floor", ImageType.BACKGROUND);
        UUID face = upload(gm, "face", ImageType.TOKEN);
        maps.setImage(gm, sessionId, boardId, floor, 1000, 800);
        assertShown(floor);
        refused(() -> look(player, hero, floor), HttpStatus.BAD_REQUEST, "Unknown image");

        UUID letter = UUID.randomUUID();
        handouts.add(gm, sessionId, new AddHandoutCommand(letter, "Letter", null, null));
        handouts.update(gm, sessionId, new UpdateHandoutCommand(letter, "Letter", "", "", scan, true, true, null));
        assertShown(scan);
        refused(() -> look(player, hero, scan), HttpStatus.BAD_REQUEST, "Unknown image");

        maps.setImage(gm, sessionId, boardId, face, 1000, 800);
        refused(() -> look(player, hero, face), HttpStatus.BAD_REQUEST, "Unknown image");
        maps.setImage(gm, sessionId, boardId, floor, 1000, 800);
        look(player, hero, face);
    }

    /** Nor a picture the GM has for something else: what it was brought for says who is to show it. */
    @ParameterizedTest
    @EnumSource(value = ImageType.class, names = {"OBJECT", "HANDOUT", "FLOOR"})
    void aPlayerGivesTheirTokenOnlyPicturesForTokens_butKeepsWhatItHas(ImageType type) {
        UUID chest = upload(gm, "chest", type);
        refused(() -> look(player, pc("Other", null), chest), HttpStatus.BAD_REQUEST, "Unknown image");

        UUID hero = pc("Hero", chest);
        tokens.updateToken(player, sessionId, boardId, new UpdateTokenCommand(hero, "Sir", "#00ff00", chest, null));
        look(player, hero, null);
        refused(() -> look(player, hero, chest), HttpStatus.BAD_REQUEST, "Unknown image");
    }

    /** The picture of a map that was shown for a while is not kept open by a player who gave it to their token. */
    @Test
    void theBackgroundOfAMapHiddenAgainIsNotShownByAPlayersToken() {
        UUID lair = upload(gm, "lair", ImageType.BACKGROUND);
        UUID hiddenMap = maps.addMap(gm, sessionId, new AddMapCommand("Lair", null)).mapId();
        maps.setImage(gm, sessionId, hiddenMap, lair, 1000, 800);
        maps.setRevealed(gm, sessionId, hiddenMap, new RevealMapCommand(true));
        UUID hero = pc("Hero", lair);
        assertShown(lair);

        maps.setRevealed(gm, sessionId, hiddenMap, new RevealMapCommand(false));
        assertHidden(lair);
        look(player, hero, null);
        refused(() -> look(player, pc("Other", null), lair), HttpStatus.BAD_REQUEST, "Unknown image");
    }

    /** That a map the players have not been shown uses it too does not take it from them. */
    @Test
    void theBackgroundOfAHiddenMapIsShown_whileSomethingElseShowsIt() {
        maps.setImage(gm, sessionId, boardId, scan, 1000, 800);
        maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(false));
        assertHidden(scan);

        UUID letter = UUID.randomUUID();
        handouts.add(gm, sessionId, new AddHandoutCommand(letter, "Letter", null, null));
        handouts.update(gm, sessionId, new UpdateHandoutCommand(letter, "Letter", "", "", scan, true, true, null));
        assertShown(scan);
        handouts.update(gm, sessionId, new UpdateHandoutCommand(letter, "Letter", "", "", scan, false, true, null));
        assertHidden(scan);
    }

    private UUID pc(String name, UUID picture) {
        return tokens.addToken(gm, sessionId, boardId, Dtos.addToken(TokenType.PC, name, "", 10, 10, "#0000ff",
                player.participantId(), picture)).token().id();
    }

    private void look(ParticipantPrincipal actor, UUID token, UUID picture) {
        tokens.updateToken(actor, sessionId, boardId, new UpdateTokenCommand(token, "Hero", "#0000ff", picture, null));
    }

    /** What the campaign has of the same is theirs to get only when a PC they all see has it. */
    @Test
    void aPlayerIsNotGivenTheGmsPicture_untilAPcOnAShownMapHasIt() {
        UUID face = upload(gm, "face", ImageType.TOKEN);
        tokens.addToken(gm, sessionId, boardId,
                Dtos.addToken(TokenType.NPC, "Orc", "", 10, 10, "#00ff00", null, face));
        UUID hiddenMap = maps.addMap(gm, sessionId, new AddMapCommand("Lair", null)).mapId();
        tokens.addToken(gm, sessionId, hiddenMap, Dtos.addToken(TokenType.PC, "Hero", "", 10, 10, "#0000ff", null, face));
        UUID theirs = upload(player, "face", ImageType.TOKEN);
        assertThat(theirs).isNotEqualTo(face);

        pc("Hero", face);
        assertThat(upload(campaign.join(members, "Bo"), "face", ImageType.TOKEN)).isEqualTo(face);
    }

    /** As a tab does that has not heard that its login is a player's now: nothing is stored as another kind than asked. */
    @ParameterizedTest
    @EnumSource(value = ImageType.class, names = "TOKEN", mode = EnumSource.Mode.EXCLUDE)
    void aPlayersPictureForAnythingButTokensIsRefused(ImageType type) {
        int before = images.list(sessionId).size();

        refused(() -> upload(player, "cave", type), HttpStatus.FORBIDDEN, "Players may only upload pictures for tokens");

        assertThat(images.list(sessionId)).hasSize(before);
    }

    /** A picture that a player gets is one they may use. */
    @Test
    void aPlayerWhoUploadsTheSameFile_getsAPictureOfTheirOwn() {
        UUID theirs = upload(player, "scan", ImageType.TOKEN);
        assertThat(theirs).isNotEqualTo(scan);
        assertShown(theirs);
        assertThat(images.listByType(gm, sessionId, ImageType.TOKEN)).extracting(ImageDto::id).containsExactly(theirs);
        assertThat(upload(player, "scan", ImageType.TOKEN)).isEqualTo(theirs);

        travelMaps.setPicture(gm, sessionId, travelId, new TravelPicture(theirs, 1, 0, 0));
        UUID again = upload(player, "scan", ImageType.TOKEN);
        assertThat(again).isNotEqualTo(theirs);
        assertShown(again);
        assertThat(upload(gm, "scan", ImageType.TOKEN)).isIn(theirs, again);
    }

    /** As of any background: players are sent one while something shows it to them. */
    @Test
    void takenOffTheMap_itIsStillTheGmsAlone_asIsEveryBackgroundNothingShows() {
        travelMaps.setPicture(gm, sessionId, travelId, null);
        assertHidden(scan);
        assertHidden(upload(gm, "floor", ImageType.FLOOR));
        assertShown(upload(gm, "orc", ImageType.TOKEN));

        maps.setImage(gm, sessionId, boardId, scan, 1000, 800);
        assertShown(scan);
    }

    /** As for an upload: the GM's own copy of the same sample is not theirs to get. */
    @Test
    void aPlayerWhoPicksTheSameSample_getsACopyOfTheirOwn() {
        String key = samples.list().stream().filter(sample -> sample.type() == ImageType.TOKEN).findFirst()
                .orElseThrow().key();
        UUID traced = samples.copyToCampaign(gm, sessionId, key, ImageType.TOKEN);
        assertThat(samples.copyToCampaign(player, sessionId, key, ImageType.TOKEN)).isEqualTo(traced);

        travelMaps.setPicture(gm, sessionId, travelId, new TravelPicture(traced, 1, 0, 0));

        UUID theirs = samples.copyToCampaign(player, sessionId, key, ImageType.TOKEN);
        assertThat(theirs).isNotEqualTo(traced);
        assertThat(images.contentType(player, sessionId, theirs)).isEqualTo("image/webp");
        assertThat(samples.copyToCampaign(player, sessionId, key, ImageType.TOKEN)).isEqualTo(theirs);
    }

    private void assertHidden(UUID picture) {
        refused(() -> images.contentType(player, sessionId, picture), HttpStatus.NOT_FOUND, "Image not found");
    }

    private void assertShown(UUID picture) {
        assertThat(images.contentType(player, sessionId, picture)).isEqualTo("image/png");
    }

    @Test
    void thePictureIsInUse_onceAMap() {
        assertThat(references.all(sessionId).get(scan)).singleElement().satisfies(use -> {
            assertThat(use.kind()).isEqualTo(PictureUse.Kind.PAINTED_OVER);
            assertThat(use.name()).isEqualTo("The March");
            assertThat(use.mapId()).isEqualTo(travelId);
        });
        travelParties.setLook(gm, sessionId, travelId, new PartyLookCommand("The Few", scan, null));
        assertThat(references.uses(sessionId, scan).message())
                .isEqualTo("Used by 1 travel map: change or delete it first");

        UUID other = store("other");
        List<BoardEvent> told = references.replace(sessionId, Map.of(scan, other));
        assertThat(told).singleElement().satisfies(event -> {
            assertThat(event.mapId()).isEqualTo(travelId);
            assertThat(event.travelChange().picture()).isEqualTo(new TravelPicture(other, 1.5, -20, 30));
            assertThat(event.travelChange().parties()).singleElement()
                    .satisfies(party -> assertThat(party.imageId()).isEqualTo(other));
            assertThat(event.playersTravelChange().picture()).as("the GMs' alone").isNull();
        });
        travelParties.setLook(gm, sessionId, travelId, new PartyLookCommand("The Few", null, null));
        List<BoardEvent> ofThePictureAlone = references.replace(sessionId, Map.of(other, scan));
        assertThat(ofThePictureAlone).singleElement()
                .satisfies(event -> assertThat(filter.forPlayers(event)).isNull());
        references.replace(sessionId, Map.of(scan, other));
        assertThat(land(gm).picture()).isEqualTo(new TravelPicture(other, 1.5, -20, 30));
    }

    @Test
    void whatIsPaintedIsMarkedAndUnmarked_forTheGmsOnly() {
        travelMaps.explore(gm, sessionId, travelId, new ExploreHexesCommand(List.of(MIDDLE), true));
        BoardEvent plainOnPlain = paint(new TravelHexes(List.of(MIDDLE, 9), new byte[]{3, 3}, null, null, null, null,
                new byte[]{1, 1}));

        assertThat(filter.forPlayers(plainOnPlain)).as("it looks as it did").isNull();
        assertThat(plainOnPlain.travelChange().hexes().painted()).containsExactly(1, 1);
        assertThat(painted()).containsExactly(9, MIDDLE);
        BoardEvent hills = paint(new TravelHexes(List.of(MIDDLE), new byte[]{4}, null, null, null, null,
                new byte[]{1}));
        assertThat(filter.forPlayers(hills).travelChange().hexes().painted()).isNull();

        paint(new TravelHexes(List.of(9), null, null, null, null, null, new byte[]{0}));
        assertThat(painted()).containsExactly(MIDDLE);
        refused(() -> paint(new TravelHexes(List.of(1, 2), null, null, null, null, null, new byte[]{1})),
                HttpStatus.BAD_REQUEST, "do not match");
    }

    @Test
    void aRoadAlongASideIsKnownWithItsOwnHex() {
        int next = GRID.next(MIDDLE, 0);
        travelMaps.explore(gm, sessionId, travelId, new ExploreHexesCommand(List.of(MIDDLE), true));

        BoardEvent event = paint(sideRoads(MIDDLE, 0b111111, 0b101, 0b100000));
        assertThat(filter.forPlayers(event).travelChange().hexes().sideRoads())
                .containsExactly(0b111111, 0b101, 0b100000);
        assertThat(filter.forPlayers(paint(sideRoads(next, 0b001000, 0, 0b1))))
                .as("it runs along the explored hex, but lies on the one that is not").isNull();
        assertThat(TravelMap.sideRoadsAt(land(player).sideRoads(), MIDDLE)).isEqualTo(0b100000_00000101_00111111);
        assertThat(TravelMap.sideRoadsAt(land(player).sideRoads(), next)).isZero();
        assertThat(TravelMap.sideRoadsAt(land(gm).sideRoads(), next)).isEqualTo(0b1_00000000_00001000);
    }

    @Test
    void noRoadRunsAlongTheMapsEdge() {
        int corner = GRID.size() - 1;
        BoardEvent event = paint(sideRoads(corner, 0xff, 0xff, 0xff));

        byte[] stored = event.travelChange().hexes().sideRoads();
        byte kept = stored[0];
        for (int side = 0; side < TravelGrid.SIDES; side++) {
            assertThat((kept >> side & 1) != 0).as("side %s", side).isEqualTo(GRID.next(corner, side) >= 0);
        }
        assertThat(kept).isBetween((byte) 1, (byte) 62);
        assertThat(stored).as("both halves of a side, and the ways in, which stay in the hex")
                .containsExactly(kept, kept, 0b111111);
        assertThat(TravelMap.sideRoadsAt(land(gm).sideRoads(), corner))
                .isEqualTo(TravelMap.sideRoadsAt(stored, 0));
        refused(() -> paint(new TravelHexes(List.of(1, 2), null, null, null, null, new byte[]{1, 1}, null)),
                HttpStatus.BAD_REQUEST, "do not match");
    }

    @Test
    void aSiteIsPutAtACorner_andStaysOfItsHex() {
        travelMaps.explore(gm, sessionId, travelId, new ExploreHexesCommand(List.of(MIDDLE), true));
        TravelSiteDto harbor = site(MIDDLE, 4);

        save(harbor);
        assertThat(filter.forPlayers(travelMaps.hideSite(gm, sessionId, travelId,
                new HideSiteCommand(harbor.id(), false))).travelChange().sites()).singleElement()
                .extracting(TravelSiteDto::place).isEqualTo(4);
        assertThat(land(player).sites()).singleElement().extracting(TravelSiteDto::place).isEqualTo(4);
        refused(() -> save(site(MIDDLE, 1)), HttpStatus.BAD_REQUEST, "a site in that hex already");
        assertThat(save(site(3, null)).travelChange().sites().getFirst().place()).as("not said").isZero();
    }

    @Test
    void aShipwreckIsASite_calledWhatItIsUntilItHasAName() {
        TravelSiteDto wreck = new TravelSiteDto(UUID.randomUUID(), 3, TravelSiteType.SHIPWRECK, "", "", "", false, null,
                0);

        assertThat(save(wreck).travelChange().sites()).singleElement().satisfies(site -> {
            assertThat(site.type()).isEqualTo(TravelSiteType.SHIPWRECK);
            assertThat(site.name()).isEqualTo("Shipwreck");
        });
    }

    @ParameterizedTest
    @ValueSource(ints = {-1, 7})
    void aHexHasSixCorners(int place) {
        refused(() -> save(site(3, place)), HttpStatus.BAD_REQUEST, "or at a corner");
        TravelSiteDto harbor = site(4, 1);
        save(harbor);
        refused(() -> travelMaps.moveSite(gm, sessionId, travelId, new MoveSiteCommand(harbor.id(), 4, place, false)),
                HttpStatus.BAD_REQUEST, "or at a corner");
    }

    @Test
    void aMapFileHasAllOfIt() throws IOException {
        paintSome();
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        mapFiles.export(gm, sessionId, travelId, true, true, file);

        UUID copyId = mapFiles.importMap(gm, sessionId, new ByteArrayInputStream(file.toByteArray())).mapId();

        TravelDto copy = land(gm, sessionId, copyId);
        assertSame(copy);
        assertThat(copy.picture()).isEqualTo(land(gm).picture());
    }

    @Test
    void aMapFileWithoutThePictureItNames_isReadWithoutOne() throws IOException {
        // As a version that does not know this use of the picture leaves it, once it was deleted there
        transactions.executeWithoutResult(done -> {
            TravelMap land = lands.findById(travelId).orElseThrow();
            land.setPicture(land.getPicture().showing(UUID.randomUUID()));
            lands.save(land);
        });
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        mapFiles.export(gm, sessionId, travelId, true, true, file);

        UUID copyId = mapFiles.importMap(gm, sessionId, new ByteArrayInputStream(file.toByteArray())).mapId();

        assertThat(land(gm, sessionId, copyId).picture()).isNull();
    }

    /** Files somebody changed: each is refused for what is wrong in it, and none leaves a map. */
    @ParameterizedTest
    @CsvSource({"painted, 5, The hexes and their values do not match",
            "painted, 7, The hexes and their values do not match",
            "sideRoads, 143, The hexes and their values do not match",
            "sideRoads, 145, The hexes and their values do not match",
            "place, 7, A site is in the middle of its hex or at a corner",
            "place, -1, A site is in the middle of its hex or at a corner",
            "scale, 0, picture", "scale, 1000000, picture", "x, 1000000000, picture", "y, -1000000000, picture"})
    void aMapFileWithAValueThatCannotBe_isRefused(String field, int value, String why) throws IOException {
        paintSome();
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        mapFiles.export(gm, sessionId, travelId, true, true, file);
        int before = board(snapshots, gm, sessionId).maps().size();

        byte[] changed = withTravelField(file.toByteArray(), field, value);
        refused(() -> mapFiles.importMap(gm, sessionId, new ByteArrayInputStream(changed)),
                HttpStatus.BAD_REQUEST, why);
        assertThat(board(snapshots, gm, sessionId).maps()).hasSize(before);
    }

    /** The map file with another value of a field of its travel map: for a layer, as many bytes of 0. */
    private byte[] withTravelField(byte[] file, String field, int value) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(file));
             ZipOutputStream zip = new ZipOutputStream(out)) {
            for (ZipEntry entry = in.getNextEntry(); entry != null; entry = in.getNextEntry()) {
                byte[] data = in.readAllBytes();
                if (entry.getName().equals("map.json")) {
                    JsonNode root = json.readTree(data);
                    JsonNode travel = root.findValue("travel");
                    ObjectNode holder = (ObjectNode) switch (field) {
                        case "place" -> travel.get("sites").get(0);
                        case "scale", "x", "y" -> travel.get("picture");
                        default -> travel;
                    };
                    assertThat(holder.has(field)).as(field).isTrue();
                    if (holder == travel) {
                        holder.put(field, new byte[value]);
                    } else {
                        holder.put(field, value);
                    }
                    data = json.writeValueAsBytes(root);
                }
                zip.putNextEntry(new ZipEntry(entry.getName()));
                zip.write(data);
            }
        }
        return out.toByteArray();
    }

    @Test
    void aCampaignFileHasAllOfIt_withThePictureThere() throws IOException {
        paintSome();
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        archives.export(sessionId, file);

        var imported = archives.importArchive(new ByteArrayInputStream(file.toByteArray()), "GM", null);

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), gm.role());
        TravelDto copy = board(snapshots, newGm, imported.sessionId()).maps().getLast().travel();
        assertSame(copy);
        assertThat(copy.picture().imageId()).isNotEqualTo(scan);
        assertThat(copy.picture().showing(scan)).isEqualTo(land(gm).picture());
        assertThat(references.all(imported.sessionId())).containsKey(copy.picture().imageId());
    }

    private void paintSome() {
        paint(new TravelHexes(List.of(9, MIDDLE), new byte[]{4, 3}, null, null, null, new byte[]{1, 1, 0, 6, 2, 4},
                new byte[]{1, 1}));
        save(site(MIDDLE, 6));
    }

    private void assertSame(TravelDto copy) {
        assertThat(copy.painted()).isEqualTo(land(gm).painted());
        assertThat(copy.sideRoads()).isEqualTo(land(gm).sideRoads());
        assertThat(copy.sites()).singleElement().extracting(TravelSiteDto::place).isEqualTo(6);
    }

    private List<Integer> painted() {
        byte[] painted = land(gm).painted();
        return IntStream.range(0, GRID.size()).filter(hex -> (painted[hex >> 3] >> (hex & 7) & 1) != 0)
                .boxed().toList();
    }

    private UUID store(String name) {
        return upload(gm, name, ImageType.BACKGROUND);
    }

    private UUID upload(ParticipantPrincipal actor, String name, ImageType type) {
        return images.store(actor, sessionId, new MockMultipartFile("file", name + ".png", "image/png",
                TestImages.pngBytes(name)), type);
    }

    private BoardEvent add(TravelPicture picture) {
        return maps.addMap(gm, sessionId, new AddMapCommand("The March",
                new NewTravelMap(8, 6, GridShape.HEX_FLAT, TravelTerrain.PLAIN, picture)));
    }

    private BoardEvent paint(TravelHexes hexes) {
        return travelMaps.paint(gm, sessionId, travelId, hexes);
    }

    /** Adds the site, and after that saves it, as the GM's page does. */
    private BoardEvent save(TravelSiteDto site) {
        return added.add(site.id()) ? travelMaps.addSite(gm, sessionId, travelId, site)
                : travelMaps.saveSite(gm, sessionId, travelId, site);
    }

    /** The roads inside a hex: the first halves of its sides, the second ones, and the ways in from its corners. */
    private static TravelHexes sideRoads(int hex, int first, int second, int in) {
        return new TravelHexes(List.of(hex), null, null, null, null,
                new byte[]{(byte) first, (byte) second, (byte) in}, null);
    }

    private static TravelSiteDto site(int hex, Integer place) {
        return new TravelSiteDto(UUID.randomUUID(), hex, TravelSiteType.PORT, "Haven", "", "", false, null, place);
    }

    private TravelDto land(ParticipantPrincipal actor) {
        return land(actor, sessionId, travelId);
    }

    private TravelDto land(ParticipantPrincipal actor, UUID campaign, UUID mapId) {
        return board(snapshots, actor, campaign).maps().stream().filter(map -> map.id().equals(mapId))
                .map(MapBoardDto::travel).findFirst().orElseThrow();
    }
}
