package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.domain.TravelTimes;
import se.eris.rrpg.remoterpg.domain.TravelVegetation;
import se.eris.rrpg.remoterpg.domain.TravelWay;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.DismissSuggestionCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.JourneyDto;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.PlacePartyCommand;
import se.eris.rrpg.remoterpg.dto.ResourcesRequest;
import se.eris.rrpg.remoterpg.dto.RestRequest;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SetResourceRequest;
import se.eris.rrpg.remoterpg.dto.SheetRollCommand;
import se.eris.rrpg.remoterpg.dto.TimeMove;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.dto.TravelDto;
import se.eris.rrpg.remoterpg.dto.TravelHexes;
import se.eris.rrpg.remoterpg.dto.TravelSuggestionDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignDeletion;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignResources;
import se.eris.rrpg.remoterpg.service.CampaignTrash;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.Journeys;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.Rests;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.SheetRolls;
import se.eris.rrpg.remoterpg.service.TimeKeeper;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TravelMaps;
import se.eris.rrpg.remoterpg.web.JourneyController;
import se.eris.rrpg.remoterpg.web.ResourceController;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The party's journeys over a travel map, hex by hex, with the time they take, halting and taking them back; the routes
 * the players suggest; and who the party is.
 */
@ApplicationTest
class JourneyTests {

    /** One row after another of eight hexes side by side: a hex's number and the one after it are neighbors. */
    private static final int COLUMNS = 8;
    private static final long HOUR = GameTime.HOUR;
    private static final long MORNING = 8 * HOUR;
    private static final int LAKE = 13;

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
    CharacterSheets sheets;
    @Autowired
    SheetRolls sheetRolls;
    @Autowired
    ResourceController resourceController;
    @Autowired
    Journeys journeys;
    @Autowired
    JourneyController controller;
    @Autowired
    TimeKeeper time;
    @Autowired
    TokenCommands tokens;
    @Autowired
    Rests rests;
    @Autowired
    CampaignResources resources;
    @Autowired
    DiceRolls dice;
    @Autowired
    PlayerFilter filter;
    @Autowired
    ArchiveService archives;
    @Autowired
    CampaignDeletion deletion;
    @Autowired
    CampaignTrash trash;

    TestCampaign campaign;
    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID boardId;
    UUID travelId;

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "Journeys", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        player = campaign.player();
        boardId = campaign.mapId();
        travelId = maps.addMap(gm, sessionId, new AddMapCommand("The March",
                new NewTravelMap(COLUMNS, 6, GridShape.HEX_POINTY, TravelTerrain.PLAIN, null))).mapId();
        travelMaps.setRules(gm, sessionId, travelId, new TravelRules(0, null, null));
        reveal(true);
        place(8);
    }

    @Nested
    class OnTheWay {

        @Test
        void goesHexByHex_andTheTimePassesOnceItIsThere() {
            keepTime(true);

            JourneyDto first = start(9, 10, 11);
            assertThat(first).isEqualTo(new JourneyDto(first.id(), 1, 3, 120, false, null));
            assertThat(land(player).parties().getFirst().hex()).isEqualTo(9);
            assertThat(land(player).terrain()[10]).as("not there yet").isZero();
            assertThat(now()).isEqualTo(MORNING);

            controller.on(sessionId, travelId, first.id(), gm);
            JourneyDto last = controller.on(sessionId, travelId, first.id(), gm);

            assertThat(last).isEqualTo(new JourneyDto(first.id(), 3, 3, 360, true, MORNING + 6 * HOUR));
            assertThat(now()).isEqualTo(MORNING + 6 * HOUR);
            assertThat(land(gm).parties().getFirst().hex()).isEqualTo(11);
            assertThat(log(player)).extracting(RollDto::note)
                    .containsExactly("Time: Day 1 · 08:00 → Day 1 · 14:00 (The party traveled 3 hexes)");
            refused(() -> controller.on(sessionId, travelId, first.id(), gm), HttpStatus.NOT_FOUND, "is over");
        }

        @Test
        void haltsWhereItIs_withTheTimeSoFar() {
            keepTime(true);
            JourneyDto journey = start(9, 10, 11);
            controller.on(sessionId, travelId, journey.id(), gm);

            JourneyDto halted = controller.halt(sessionId, travelId, journey.id(), gm);

            assertThat(halted.over()).isTrue();
            assertThat(halted.hexes()).isEqualTo(2);
            assertThat(now()).isEqualTo(MORNING + 4 * HOUR);
            assertThat(land(player).terrain()[11]).as("never told of").isZero();
            refused(() -> controller.halt(sessionId, travelId, journey.id(), gm), HttpStatus.NOT_FOUND, "is over");
        }

        @Test
        void withoutInGameTime_theLogTellsHowLongItTook() {
            JourneyDto journey = start(9);

            assertThat(journey.over()).isTrue();
            assertThat(journey.to()).isNull();
            assertThat(log(player)).extracting(RollDto::note).containsExactly("The party traveled 1 hex, 2 h");
        }

        @Test
        void aTimeThePlayersDoNotSee_isNotToldInTheLog() {
            keepTime(false);
            start(9);

            assertThat(log(player)).isEmpty();
            assertThat(log(gm)).hasSize(1);
        }

        @Test
        void oneThatWasLeft_isOverAsTheNextBegins() {
            keepTime(true);
            JourneyDto left = start(9, 10, 11);

            start(10);

            assertThat(now()).as("2 h of the one left, 2 h of the next").isEqualTo(MORNING + 4 * HOUR);
            assertThat(log(gm)).hasSize(2);
            refused(() -> controller.on(sessionId, travelId, left.id(), gm), HttpStatus.NOT_FOUND, "is over");
        }

        @Test
        void isOverWhenThePartyWasPutElsewhere_whichStays() {
            JourneyDto journey = start(9, 10, 11);
            place(30);

            JourneyDto over = controller.on(sessionId, travelId, journey.id(), gm);

            assertThat(over.over()).isTrue();
            assertThat(over.hexes()).isEqualTo(1);
            assertThat(land(gm).parties().getFirst().hex()).isEqualTo(30);
            refused(() -> controller.undo(sessionId, travelId, journey.id(), gm), HttpStatus.CONFLICT, "moved on");
        }

        @Test
        void isOverWhenTheMapIsHidden_whereNoneBegins() {
            JourneyDto journey = start(9, 10);
            reveal(false);

            assertThat(controller.on(sessionId, travelId, journey.id(), gm).hexes()).isEqualTo(1);
            refused(() -> start(10), HttpStatus.CONFLICT, "Show the map");
        }

        @Test
        void hiddenMeanwhile_itsEndIsTheGmsToRead() {
            JourneyDto journey = start(9, 10);
            reveal(false);
            controller.halt(sessionId, travelId, journey.id(), gm);

            assertThat(log(player)).isEmpty();
            assertThat(log(gm)).hasSize(1);
        }

        /** As the time of a fight on a hidden map does: else the players would see it move for nothing they know of. */
        @Test
        void hiddenMeanwhile_theTimeWaitsUntilTheMapIsShown() {
            keepTime(true);
            JourneyDto journey = start(9, 10);
            reveal(false);

            JourneyDto halted = controller.halt(sessionId, travelId, journey.id(), gm);
            assertThat(halted.over()).isTrue();
            assertThat(halted.to()).isNull();
            assertThat(now()).isEqualTo(MORNING);
            assertThat(log(gm)).extracting(RollDto::note).containsExactly(
                    "The party traveled 1 hex, 2 h (the time passes once the map is shown)");

            reveal(true);
            assertThat(now()).isEqualTo(MORNING + 2 * HOUR);
        }

        @ParameterizedTest
        @ValueSource(booleans = {false, true})
        void takenBackAfterItWaited_noTimeHasPassed(boolean shownFirst) {
            keepTime(true);
            JourneyDto journey = start(9, 10);
            reveal(false);
            controller.halt(sessionId, travelId, journey.id(), gm);
            if (shownFirst) {
                reveal(true);
            }
            controller.undo(sessionId, travelId, journey.id(), gm);
            reveal(true);

            assertThat(now()).isEqualTo(MORNING);
        }

        /** No longer kept, the time lost what waited: there is nothing to take back. */
        @Test
        void takenBackAfterWhatWaitedWasDropped_theTimeDoesNotGoBack() {
            keepTime(true);
            JourneyDto journey = start(9, 10);
            reveal(false);
            controller.halt(sessionId, travelId, journey.id(), gm);
            time.update(gm, sessionId, new GameTime(false, null, true, 10, null, Map.of(), Map.of()));
            keepTime(true);
            controller.undo(sessionId, travelId, journey.id(), gm);
            reveal(true);

            assertThat(now()).isEqualTo(MORNING);
        }

        /** They see neither, so it tells them nothing. */
        @Test
        void aTimeThePlayersDoNotSee_passesOnAHiddenMapToo() {
            keepTime(false);
            JourneyDto journey = start(9, 10);
            reveal(false);
            controller.halt(sessionId, travelId, journey.id(), gm);
            assertThat(now()).isEqualTo(MORNING + 2 * HOUR);
        }

        @Test
        void takesAsLongAsTheMapSays() {
            travelMaps.setRules(gm, sessionId, travelId, new TravelRules(0, new TravelTimes(50, null, null,
                    Map.of(), Map.of()), null));
            assertThat(start(9).minutes()).isEqualTo(50);
        }

        @Test
        void byBoat_fromShoreToShore() {
            lake();
            place(LAKE - 1);

            JourneyDto over = controller.start(sessionId, travelId,
                    new TravelCommand(List.of(LAKE, LAKE + 1), TravelWay.BOAT, null), gm);
            assertThat(controller.on(sessionId, travelId, over.id(), gm).minutes()).isEqualTo(120);
            assertThat(land(gm).parties().getFirst().hex()).isEqualTo(LAKE + 1);

            place(LAKE - 1);
            refused(() -> controller.start(sessionId, travelId,
                    new TravelCommand(List.of(LAKE, LAKE + 1, LAKE + 2), TravelWay.BOAT, null), gm), HttpStatus.BAD_REQUEST,
                    "by boat");
        }

        @Test
        void aRouteThatCannotBeGoneIsRefused_andSoIsAPlayer() {
            lake();
            place(LAKE - 1);
            refused(() -> start(LAKE), HttpStatus.BAD_REQUEST, "on foot");
            refused(() -> start(30), HttpStatus.BAD_REQUEST, "from hex to hex");
            refused(() -> start(), HttpStatus.BAD_REQUEST, "Which hexes");
            refused(() -> start(LAKE - 2, LAKE - 1), HttpStatus.BAD_REQUEST, "from hex to hex");
            refused(() -> controller.start(sessionId, travelId, new TravelCommand(List.of(1), null, null), gm),
                    HttpStatus.BAD_REQUEST, "how is missing");
            refused(() -> controller.start(sessionId, boardId, new TravelCommand(List.of(1), TravelWay.FOOT, null), gm),
                    HttpStatus.BAD_REQUEST, "only be done on a travel map");
            refused(() -> controller.start(sessionId, travelId, new TravelCommand(List.of(LAKE - 2), TravelWay.FOOT, null),
                    player), HttpStatus.FORBIDDEN, "Only the game master");
            JourneyDto journey = start(LAKE - 2, LAKE - 3);
            refused(() -> controller.on(sessionId, travelId, journey.id(), player), HttpStatus.FORBIDDEN,
                    "Only the game master");
            refused(() -> controller.halt(sessionId, travelId, journey.id(), player), HttpStatus.FORBIDDEN,
                    "Only the game master");
            refused(() -> controller.undo(sessionId, travelId, journey.id(), player), HttpStatus.FORBIDDEN,
                    "Only the game master");
            refused(() -> controller.undo(sessionId, travelId, journey.id(), gm), HttpStatus.NOT_FOUND, "Too late");
        }

        @Test
        void fromNowhere_thereIsNoRoute() {
            travelMaps.placeParty(gm, sessionId, travelId, new PlacePartyCommand(null, List.of(), null));
            refused(() -> start(9), HttpStatus.BAD_REQUEST, "not on the map yet");
        }
    }

    @Nested
    class TakenBack {

        @Test
        void thePartyTheHexesAndTheTimeGoBack_andTheLineIsStruckThrough() {
            keepTime(true);
            place(10); // explored already: it stays so
            place(8);
            JourneyDto journey = start(9, 10, 11);
            controller.on(sessionId, travelId, journey.id(), gm);
            controller.on(sessionId, travelId, journey.id(), gm);
            time.move(gm, sessionId, new TimeMove(HOUR, null));

            controller.undo(sessionId, travelId, journey.id(), gm);

            assertThat(land(gm).parties().getFirst().hex()).isEqualTo(8);
            assertThat(land(player).terrain()[9]).isZero();
            assertThat(land(player).terrain()[10]).isNotZero();
            assertThat(land(player).terrain()[11]).isZero();
            assertThat(now()).as("the hour since stays").isEqualTo(MORNING + HOUR);
            assertThat(log(gm)).singleElement().satisfies(line -> assertThat(line.undone()).isTrue());
            refused(() -> controller.undo(sessionId, travelId, journey.id(), gm), HttpStatus.NOT_FOUND, "Too late");
        }

        @Test
        void notWithTheCampaignForgotten() {
            JourneyDto journey = start(9);
            journeys.forget(sessionId);
            refused(() -> controller.undo(sessionId, travelId, journey.id(), gm), HttpStatus.NOT_FOUND, "Too late");
        }
    }

    @Nested
    class Suggested {

        @Test
        void everybodySeesIt_untilThePartyMoves() {
            BoardEvent event = suggest(9, 10);

            TravelSuggestionDto route = new TravelSuggestionDto(player.participantId(), List.of(9, 10), TravelWay.FOOT,
                    travelId);
            assertThat(event.travelChange().suggestions()).containsExactly(route);
            assertThat(heard(event).suggestions()).containsExactly(route);
            assertThat(land(gm).suggestions()).containsExactly(route);
            assertThat(land(player).suggestions()).containsExactly(route);

            assertThat(heard(suggest(16)).suggestions()).as("one each").hasSize(1);
            assertThat(heard(travelMaps.placeParty(gm, sessionId, travelId, new PlacePartyCommand(9, null, null)))
                    .suggestionsGone()).containsExactly(player.participantId());
            assertThat(land(player).suggestions()).isEmpty();
        }

        @Test
        void isTakenAway_byThePlayerOrTheGm_butNotByAnother() {
            ParticipantPrincipal bo = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.PLAYER);
            suggest(9);
            refused(() -> dismiss(bo, player.participantId()), HttpStatus.FORBIDDEN, "your own");
            assertThat(dismiss(player, null).travelChange().suggestionsGone())
                    .containsExactly(player.participantId());
            assertThat(land(gm).suggestions()).isEmpty();
            assertThat(dismiss(player, null)).as("nothing changed, so nobody is told").isNull();
            suggest(9);
            assertThat(dismiss(gm, player.participantId()).travelChange().suggestionsGone())
                    .containsExactly(player.participantId());
        }

        /** Else each would send everybody all the others' too. */
        @Test
        void anothersIsNotSentAgain() {
            ParticipantPrincipal bo = campaign.join(members, "Bo");
            suggest(9);
            BoardEvent event = travelMaps.suggest(bo, sessionId, travelId,
                    new TravelCommand(List.of(16), TravelWay.FOOT, null));
            assertThat(event.travelChange().suggestions()).extracting(TravelSuggestionDto::participantId)
                    .containsExactly(bo.participantId());
            assertThat(land(gm).suggestions()).hasSize(2);
        }

        @Test
        void goesWithThePlayer() {
            suggest(9);
            members.removeParticipant(gm, null, sessionId, player.participantId());
            assertThat(land(gm).suggestions()).isEmpty();
            refused(() -> suggest(9), HttpStatus.FORBIDDEN, "no longer in this campaign");
            assertThat(land(gm).suggestions()).as("nor from one who waited while they were removed").isEmpty();
        }

        @Test
        void goesWithTheCampaign_asDoItsJourneys() {
            suggest(16);
            deletion.delete(sessionId, false);
            refused(() -> suggest(9), HttpStatus.FORBIDDEN, "no longer in this campaign");
            trash.restore(sessionId);
            assertThat(land(gm).suggestions()).isEmpty();
        }

        @Test
        void isNotPutInACampaignFile() throws IOException {
            suggest(9);
            ByteArrayOutputStream file = new ByteArrayOutputStream();
            archives.export(sessionId, file);
            assertThat(contentOf(file)).contains("The March").doesNotContain("suggestions")
                    .doesNotContain(player.participantId().toString());
        }

        private static String contentOf(ByteArrayOutputStream file) throws IOException {
            StringBuilder content = new StringBuilder();
            try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(file.toByteArray()))) {
                while (zip.getNextEntry() != null) {
                    content.append(new String(zip.readAllBytes(), StandardCharsets.UTF_8));
                }
            }
            return content.toString();
        }

        /** Refusing it would tell the player what they have not explored. */
        @Test
        void overWaterTheyHaveNotSeen_itIsNotRefused() {
            lake();
            place(LAKE - 1);
            assertThat(suggest(LAKE, LAKE + 1).travelChange().suggestions()).hasSize(1);
        }

        @Test
        void whatIsNoRouteIsRefused_andSoIsTheGm() {
            refused(() -> suggest(30), HttpStatus.BAD_REQUEST, "from hex to hex");
            refused(() -> travelMaps.suggest(gm, sessionId, travelId, new TravelCommand(List.of(9), TravelWay.FOOT, null)),
                    HttpStatus.BAD_REQUEST, "Only players");
            reveal(false);
            refused(() -> suggest(9), HttpStatus.NOT_FOUND, "Map not found");
            refused(() -> dismiss(player, null), HttpStatus.NOT_FOUND, "Map not found");
        }
    }

    /** A route over a map of 30 x 30 hexes, to and fro. */
    @Nested
    class AsFarAsCanBe {

        @BeforeEach
        void aLargerMap() {
            travelId = maps.addMap(gm, sessionId, new AddMapCommand("The North",
                    new NewTravelMap(30, 30, GridShape.HEX_POINTY, TravelTerrain.HILLS, null))).mapId();
            reveal(true);
            place(0);
        }

        @Test
        void aLongerWayIsRefused_suggestedOrTraveled() {
            Integer[] tooFar = toAndFro(TravelMaps.MAX_ROUTE + 1);
            refused(() -> suggest(tooFar), HttpStatus.BAD_REQUEST, "at most 500 hexes");
            refused(() -> start(tooFar), HttpStatus.BAD_REQUEST, "at most 500 hexes");
        }

        @Test
        void theSlowestOfAllTakesNoTimeBack() {
            byte[] marsh = new byte[30 * 30];
            Arrays.fill(marsh, TravelVegetation.MARSH.code());
            travelMaps.paint(gm, sessionId, travelId, new TravelHexes(IntStream.range(0, marsh.length).boxed().toList(),
                    null, marsh, null, null, null, null));
            travelMaps.setRules(gm, sessionId, travelId, new TravelRules(0, new TravelTimes(TravelTimes.MAX_MINUTES,
                    60, 10, Map.of(TravelTerrain.HILLS, TravelTimes.MAX_PERCENT),
                    Map.of(TravelVegetation.MARSH, TravelTimes.MAX_PERCENT)), null));

            JourneyDto journey = start(toAndFro(TravelMaps.MAX_ROUTE));
            while (!journey.over()) {
                journey = controller.on(sessionId, travelId, journey.id(), gm);
            }
            assertThat(journey.minutes()).as("a hundred weeks a hex")
                    .isEqualTo(TravelMaps.MAX_ROUTE * TravelTimes.MAX_MINUTES * 100);
        }

        private static Integer[] toAndFro(int hexes) {
            return IntStream.rangeClosed(1, hexes).map(i -> i / 30 % 2 == 0 ? i : i / 30 * 30 + 29 - i % 30).boxed()
                    .toArray(Integer[]::new);
        }
    }

    @Nested
    class HowLongItTakes {

        @Test
        void thePlayersAreTold_forTheRoutesTheySuggest_butNotOfTheRules() {
            TravelTimes slow = new TravelTimes(240, 30, 6, Map.of(TravelTerrain.HILLS, 200), null);

            BoardEvent event = travelMaps.setRules(gm, sessionId, travelId, new TravelRules(2, slow, null));

            assertThat(event.travelChange().rules()).isEqualTo(new TravelRules(2, slow, null).withBase(TravelTerrain.PLAIN));
            assertThat(heard(event)).isEqualTo(TravelChange.builder().times(slow).build());
            assertThat(land(player).times()).isEqualTo(slow);
            assertThat(land(player).rules()).isNull();
            assertThat(land(gm).rules().times()).isEqualTo(slow);
        }

        @ParameterizedTest
        @CsvSource({"0, 60, 10, 100", "10081, 60, 10, 100", "60, 0, 10, 100", "60, 60, 0, 100", "60, 60, 10, 9",
                "60, 60, 10, 1001"})
        void outOfBoundsItIsRefused(int hex, int water, int km, int hills) {
            refused(() -> travelMaps.setRules(gm, sessionId, travelId, new TravelRules(1, new TravelTimes(hex, water,
                    km, Map.of(TravelTerrain.HILLS, hills), null), null)), HttpStatus.BAD_REQUEST, "from");
        }
    }

    @Nested
    class TheParty {

        @BeforeEach
        void aRestHeals() {
            resources.update(gm, sessionId, new ResourcesRequest(List.of(), List.of(new Rest("Rest", true))));
        }

        @Test
        void isThePcsThePlayersControl_whereverTheyStand() {
            maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(true));
            token(TokenType.PC, "Tove", player.participantId());
            token(TokenType.PC, "Nobody's", null);
            token(TokenType.NPC, "Wolf", null);

            RollDto roll = dice.roll(gm, sessionId, new RollCommand("d20", false, travelId, true, null, null, null));
            assertThat(roll.pcs()).extracting(RollDto.PcRoll::name).containsExactly("Tove");
            assertThat(rests.rest(gm, sessionId, new RestRequest("Rest", travelId, null)).rest().names())
                    .containsExactly("Tove");
        }

        /** Everybody reads the log: also those who have not been shown the map the PC waits on. */
        @Test
        void aPcOnlyOnAHiddenMapIsCalledByItsPlayerInTheLog_andTheGmIsToldItsName() {
            maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(false));
            UUID tokenId = token(TokenType.PC, "Prince", player.participantId());

            RollDto roll = dice.roll(gm, sessionId, new RollCommand("d20", false, travelId, true, null, null, null));
            assertThat(roll.pcs()).singleElement().satisfies(pc -> {
                assertThat(pc.name()).isEqualTo("Alice's PC");
                assertThat(pc.tokenId()).isNotNull().isNotEqualTo(tokenId);
                assertThat(pc.results()).hasSize(1);
            });
            assertThat(resourceController.rest(sessionId, new RestRequest("Rest", travelId, null), gm).names())
                    .containsExactly("Prince");

            assertThat(dice.visibleTo(player, sessionId, false)).hasSize(2)
                    .allSatisfy(line -> assertThat(line.toString()).contains("Alice's PC").doesNotContain("Prince")
                            .doesNotContain(tokenId.toString()));
        }

        /** The same for a map of tokens the players were not shown: a roll for its PCs, or a rest there. */
        @Test
        void thePcsOfAHiddenMapItselfAreCalledByTheirPlayersToo() {
            maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(false));
            UUID prince = token(TokenType.PC, "Prince", player.participantId());
            UUID nobodys = token(TokenType.PC, "Nobody's", null);

            assertThat(dice.roll(gm, sessionId, new RollCommand("d20", false, boardId, true, null, null, null)).pcs())
                    .extracting(RollDto.PcRoll::name).containsExactly("A PC", "Alice's PC");
            assertThat(resourceController.rest(sessionId, new RestRequest("Rest", boardId, null), gm).names())
                    .containsExactly("Nobody's", "Prince");

            assertThat(dice.visibleTo(player, sessionId, false)).hasSize(2).allSatisfy(line -> assertThat(line
                    .toString()).contains("Alice's PC", "A PC").doesNotContain("Prince", "Nobody", prince.toString(),
                    nobodys.toString()));

            maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(true));
            assertThat(dice.roll(gm, sessionId, new RollCommand("d20", false, boardId, true, null, null, null)).pcs())
                    .extracting(RollDto.PcRoll::name).containsExactly("Nobody's", "Prince");
        }

        /** A roll from its sheet and a change of a resource everybody sees say no more of it than a roll for all. */
        @Test
        void aPcOfAHiddenMapIsCalledByItsPlayerInTheLinesOfItsSheetToo() {
            maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(false));
            UUID prince = token(TokenType.PC, "Prince", player.participantId());
            sheets.replace(gm, sessionId, prince, Dtos.sheetInput(Map.of(), Map.of("Dodge", 30), null, null, null, null,
                    null, null));
            UUID bennies = resources.update(gm, sessionId, new ResourcesRequest(List.of(new Resource(null, "Bennies", 3,
                    null, false, true, null, false, true)), List.of())).event().resources().getFirst().id();
            SheetRollCommand dodge = new SheetRollCommand(prince, SheetRollCommand.Kind.SKILL, "Dodge");
            SetResourceRequest spent = new SetResourceRequest(bennies, null, -1, null);

            sheetRolls.roll(gm, sessionId, dodge);
            resourceController.setResource(sessionId, prince, spent, gm);

            assertThat(dice.visibleTo(player, sessionId, false)).hasSize(2).allSatisfy(line -> {
                assertThat(line.toString()).contains("Alice's PC").doesNotContain("Prince", prince.toString());
                assertThat(line.tokenId()).as("a line about a PC, not its maker").isNotNull();
            });

            maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(true));
            RollDto shown = sheetRolls.roll(gm, sessionId, dodge);
            assertThat(shown.name()).isEqualTo("Prince");
            assertThat(shown.tokenId()).isEqualTo(prince);
        }

        /** Each of a character's tokens on the map is rolled for, and the log tells their lines apart. */
        @Test
        void aPcTwiceOnAHiddenMap_andOnceWhereThePlayersSeeIt_hasItsNameAndLinesOfItsOwn() {
            maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(false));
            UUID there = token(TokenType.PC, "Prince", player.participantId());
            tokens.copyTokens(gm, sessionId, boardId, new CopyTokensCommand(List.of(there), 140, 70, null));
            UUID shownId = maps.addMap(gm, sessionId, new AddMapCommand("The inn")).mapId();
            maps.setRevealed(gm, sessionId, shownId, new RevealMapCommand(true));
            tokens.copyTokens(gm, sessionId, shownId, new CopyTokensCommand(List.of(there), 70, 70, null));

            List<RollDto.PcRoll> pcs = dice.roll(gm, sessionId, new RollCommand("d20", false, boardId, true, null, null,
                    null)).pcs();
            assertThat(pcs).extracting(RollDto.PcRoll::name).containsOnly("Prince");
            assertThat(pcs).extracting(RollDto.PcRoll::tokenId).doesNotHaveDuplicates().doesNotContain(there);
        }

        @Test
        void aRestNamesOnlySoManyInTheLog() {
            maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(true));
            for (int i = 0; i < 103; i++) {
                token(TokenType.PC, "Pc %03d".formatted(i), player.participantId());
            }

            assertThat(resourceController.rest(sessionId, new RestRequest("Rest", travelId, null), gm).names()).hasSize(103);

            RollDto line = dice.visibleTo(player, sessionId, false).getLast();
            assertThat(line.note()).startsWith("Rest: Pc 000, Pc 001").endsWith("Pc 098, Pc 099 and 3 more");
            assertThat(line.pcs()).hasSize(100);
        }

        /** Its token on the map they see is the one named, whichever was found first. */
        @Test
        void aPcOnAShownMapTooHasItsNameThere() {
            maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(false));
            UUID there = token(TokenType.PC, "Prince", player.participantId());
            UUID shownId = maps.addMap(gm, sessionId, new AddMapCommand("The inn")).mapId();
            maps.setRevealed(gm, sessionId, shownId, new RevealMapCommand(true));
            UUID here = tokens.copyTokens(gm, sessionId, shownId, new CopyTokensCommand(List.of(there), 70, 70, null))
                    .getFirst().token().id();

            assertThat(dice.roll(gm, sessionId, new RollCommand("d20", false, travelId, true, null, null, null)).pcs())
                    .singleElement().satisfies(pc -> {
                        assertThat(pc.name()).isEqualTo("Prince");
                        assertThat(pc.tokenId()).isEqualTo(here);
                    });
        }

        @Test
        void isNobody_whileNoPlayerHasAPc() {
            refused(() -> dice.roll(gm, sessionId, new RollCommand("d20", false, travelId, true, null, null, null)),
                    HttpStatus.BAD_REQUEST, "No player has a PC");
            refused(() -> rests.rest(gm, sessionId, new RestRequest("Rest", travelId, null)), HttpStatus.BAD_REQUEST,
                    "The party has nobody to rest");
        }

        private UUID token(TokenType type, String label, UUID owner) {
            return tokens.addToken(gm, sessionId, boardId, Dtos.addToken(type, label, "", 70, 70, "#ffffff", owner, null))
                    .token().id();
        }
    }

    /** A lake in one hex, with land on both sides. */
    private void lake() {
        travelMaps.paint(gm, sessionId, travelId, new TravelHexes(List.of(LAKE),
                new byte[]{TravelTerrain.LAKE.code()}, null, null, null, null, null));
    }

    private void keepTime(boolean playersSee) {
        time.update(gm, sessionId, new GameTime(true, null, playersSee, 10, null, Map.of(), Map.of()));
    }

    private long now() {
        return board(snapshots, gm, sessionId).settings().time().now();
    }

    private JourneyDto start(Integer... hexes) {
        return controller.start(sessionId, travelId, new TravelCommand(List.of(hexes), TravelWay.FOOT, null), gm);
    }

    private BoardEvent suggest(Integer... hexes) {
        return travelMaps.suggest(player, sessionId, travelId, new TravelCommand(List.of(hexes), TravelWay.FOOT, null));
    }

    private BoardEvent dismiss(ParticipantPrincipal actor, UUID participantId) {
        return travelMaps.dismiss(actor, sessionId, travelId, new DismissSuggestionCommand(participantId));
    }

    private void place(int hex) {
        travelMaps.placeParty(gm, sessionId, travelId, new PlacePartyCommand(hex, null, null));
    }

    private void reveal(boolean revealed) {
        maps.setRevealed(gm, sessionId, travelId, new RevealMapCommand(revealed));
    }

    private List<RollDto> log(ParticipantPrincipal viewer) {
        return dice.visibleTo(viewer, sessionId, false);
    }

    /** What the players are told by the event. */
    private TravelChange heard(BoardEvent event) {
        BoardEvent players = filter.forPlayers(event);
        assertThat(players).isNotNull();
        return players.travelChange();
    }

    private TravelDto land(ParticipantPrincipal viewer) {
        return board(snapshots, viewer, sessionId).maps().stream().filter(map -> map.id().equals(travelId)).findFirst()
                .orElseThrow().travel();
    }
}
