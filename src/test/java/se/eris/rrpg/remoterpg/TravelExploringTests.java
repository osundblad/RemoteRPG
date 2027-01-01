package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.TravelGrid;
import se.eris.rrpg.remoterpg.domain.TravelPartyKind;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.TravelSiteType;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ExploreHexesCommand;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.HideSiteCommand;
import se.eris.rrpg.remoterpg.dto.MoveSiteCommand;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.PartyLookCommand;
import se.eris.rrpg.remoterpg.dto.PictureUse;
import se.eris.rrpg.remoterpg.dto.PlacePartyCommand;
import se.eris.rrpg.remoterpg.dto.RemoveSiteCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.dto.TravelDto;
import se.eris.rrpg.remoterpg.dto.TravelHexes;
import se.eris.rrpg.remoterpg.dto.TravelPartyDto;
import se.eris.rrpg.remoterpg.dto.TravelSiteDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageReferences;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapFileService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TravelMaps;
import se.eris.rrpg.remoterpg.service.TravelParties;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Exploring a travel map: by hand, and as the party is put in a hex; and its sites. The players learn of a hex, and of
 * the site in it, when it is explored, and never of what is the GM's.
 */
@ApplicationTest
class TravelExploringTests {

    private static final int COLUMNS = 8;
    private static final TravelGrid GRID = new TravelGrid(GridShape.HEX_FLAT, COLUMNS, 6);
    /** A hex in the middle of the map, with all its neighbors. */
    private static final int MIDDLE = 2 * COLUMNS + 3;
    /** A hex in the corner, far from the middle. */
    private static final int CORNER = GRID.size() - 1;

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
    TransactionTemplate transactions;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID boardId;
    UUID travelId;

    /** The sites {@link #save} has added. */
    private final Set<UUID> added = new HashSet<>();

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Exploring", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        player = campaign.player();
        boardId = campaign.mapId();
        travelId = maps.addMap(gm, sessionId, new AddMapCommand("The March",
                new NewTravelMap(COLUMNS, 6, GridShape.HEX_FLAT, TravelTerrain.PLAIN, null))).mapId();
    }

    @Nested
    class ByHand {

        @Test
        void thePlayersLearnWhatIsInTheHexes_andForgetItWhenTheyAreHiddenAgain() {
            show();
            BoardEvent event = explore(true, MIDDLE, CORNER);

            assertThat(event.travelChange().explored()).containsExactly(MIDDLE, CORNER);
            assertThat(event.travelChange().hexes()).as("the GM has the land already").isNull();
            TravelChange learned = heard(event);
            assertThat(learned.explored()).containsExactly(MIDDLE, CORNER);
            assertThat(learned.hexes().hexes()).containsExactlyInAnyOrder(MIDDLE, CORNER);
            assertThat(learned.hexes().terrain()).containsOnly(TravelTerrain.PLAIN.code());

            TravelChange forgotten = heard(explore(false, CORNER));
            assertThat(forgotten.unexplored()).containsExactly(CORNER);
            assertThat(forgotten.explored()).isNull();
            assertThat(forgotten.hexes().hexes()).containsExactly(CORNER);
            assertThat(forgotten.hexes().terrain()).containsExactly(0);
            assertThat(land(player).terrain()[CORNER]).isZero();
            assertThat(land(player).terrain()[MIDDLE]).isEqualTo(TravelTerrain.PLAIN.code());
        }

        @Test
        void theRiversAndRoadsSharedWithAnExploredHexComeWithIt() {
            int neighbor = IntStream.range(0, GRID.size()).filter(hex -> GRID.next(hex, 1) == MIDDLE).findFirst()
                    .orElseThrow();
            travelMaps.paint(gm, sessionId, travelId,
                    new TravelHexes(List.of(neighbor), null, null, null, new byte[]{0b111111}, null, null));
            show();

            TravelHexes learned = heard(explore(true, MIDDLE)).hexes();
            assertThat(learned.hexes()).containsExactlyInAnyOrder(MIDDLE, neighbor);
            int at = learned.hexes().indexOf(neighbor);
            assertThat(learned.lines()[at]).isEqualTo((byte) 0b010010);
            assertThat(learned.terrain()[at]).as("the hex itself stays unknown").isZero();
        }

        @Test
        void aHexAlreadySo_isNoNews() {
            show();
            explore(true, MIDDLE);

            BoardEvent again = explore(true, MIDDLE);
            assertThat(again.travelChange().explored()).isNull();
            assertThat(filter.forPlayers(again)).isNull();
        }

        @Test
        void onAMapThePlayersDoNotSee_theyHearNothing() {
            assertThat(filter.forPlayers(explore(true, MIDDLE))).isNull();
            assertThat(filter.forPlayers(place(MIDDLE))).isNull();
        }

        @Test
        void hexesNotOnTheMapAreRefused_andSoIsAPlayer() {
            refused(() -> explore(true), HttpStatus.BAD_REQUEST, "Which hexes");
            refused(() -> explore(true, GRID.size()), HttpStatus.BAD_REQUEST, "not on the map");
            refused(() -> travelMaps.explore(player, sessionId, travelId, new ExploreHexesCommand(List.of(1), true)),
                    HttpStatus.FORBIDDEN, "Only the game master");
        }
    }

    @Nested
    class TheParty {

        @Test
        void isNowhereAtFirst_andExploresWhatIsAroundIt() {
            assertThat(land(gm).parties().getFirst()).isEqualTo(unplaced(travelId));
            show();

            BoardEvent event = place(MIDDLE);

            assertThat(event.travelChange().parties().getFirst().hex()).isEqualTo(MIDDLE);
            assertThat(event.travelChange().explored()).hasSize(7);
            assertThat(heard(event).parties().getFirst().hex()).isEqualTo(MIDDLE);
            assertThat(heard(event).hexes().hexes()).hasSize(7);
            assertThat(land(player).parties().getFirst().hex()).isEqualTo(MIDDLE);
        }

        @ParameterizedTest
        @CsvSource({"0, 1", "1, 7", "2, 19"})
        void exploresAsFarAsTheGmSaid(int around, int explored) {
            BoardEvent rules = travelMaps.setRules(gm, sessionId, travelId, new TravelRules(around, null, null));

            assertThat(rules.travelChange().rules().exploredAround()).isEqualTo(around);
            assertThat(land(gm).rules().exploredAround()).isEqualTo(around);
            assertThat(place(MIDDLE).travelChange().explored()).hasSize(explored);
        }

        @Test
        void aMoveIsTakenBack_withOnlyWhatItExplored() {
            show();
            place(MIDDLE);
            int next = GRID.next(MIDDLE, 0);
            List<Integer> fresh = place(next).travelChange().explored();

            BoardEvent back = travelMaps.placeParty(gm, sessionId, travelId, new PlacePartyCommand(MIDDLE, fresh, null));

            assertThat(back.travelChange().parties().getFirst().hex()).isEqualTo(MIDDLE);
            assertThat(heard(back).unexplored()).containsExactlyElementsOf(fresh);
            assertThat(land(player).explored()).isEqualTo(land(gm).explored());
            assertThat(IntStream.range(0, GRID.size()).filter(hex -> land(player).terrain()[hex] != 0))
                    .containsExactlyInAnyOrderElementsOf(GRID.around(MIDDLE, 1));

            travelMaps.placeParty(gm, sessionId, travelId, new PlacePartyCommand(null, List.of(), null));
            assertThat(land(gm).parties().getFirst().hex()).as("before it was first placed").isNull();
        }

        @Test
        void movesWhereAllIsExplored_andThePlayersSeeIt() {
            show();
            place(MIDDLE);
            place(GRID.next(MIDDLE, 0));

            TravelChange back = heard(place(MIDDLE));

            assertThat(back.parties().getFirst().hex()).isEqualTo(MIDDLE);
            assertThat(back.explored()).isNull();
            assertThat(back.hexes()).isNull();
        }

        @Test
        void hasANameAndAPicture_whichThenIsInUse() {
            UUID wagon = images.store(gm, sessionId, new MockMultipartFile("file", "wagon.png", "image/png",
                    TestImages.pngBytes("wagon")), ImageType.TOKEN);
            show();

            BoardEvent event = look(" The company ", wagon);

            assertThat(heard(event).parties().getFirst()).isEqualTo(new TravelPartyDto(travelId, TravelPartyKind.PLAYERS, null,
                    "The company", wagon, false, null, List.of(), List.of(), List.of()));
            assertThat(land(player).parties().getFirst()).isEqualTo(heard(event).parties().getFirst());
            assertThat(references.all(sessionId).get(wagon)).singleElement().satisfies(use -> {
                assertThat(use.kind()).isEqualTo(PictureUse.Kind.PARTY);
                assertThat(use.name()).isEqualTo("The company");
                assertThat(use.mapId()).isEqualTo(travelId);
            });
            assertThat(references.uses(sessionId, wagon).message())
                    .isEqualTo("Used by 1 travel map: change or delete it first");

            UUID other = images.store(gm, sessionId, new MockMultipartFile("file", "cart.png", "image/png",
                    TestImages.pngBytes("cart")), ImageType.TOKEN);
            assertThat(references.replace(sessionId, Map.of(wagon, other))).singleElement()
                    .satisfies(told -> assertThat(heard(told).parties()).singleElement()
                            .satisfies(party -> assertThat(party.imageId()).isEqualTo(other)));
            assertThat(land(gm).parties().getFirst().imageId()).isEqualTo(other);

            assertThat(look(" ", null).travelChange().parties().getFirst().name()).isEqualTo("The party");
            assertThat(look("The " + (char) 0x202E + "company\n", null).travelChange().parties().getFirst().name())
                    .as("without what turns the text around").isEqualTo("The company");
        }

        @Test
        void whatCannotBeIsRefused() {
            refused(() -> place(CORNER + 1), HttpStatus.BAD_REQUEST, "not on the map");
            refused(() -> place(null), HttpStatus.BAD_REQUEST, "Which hex is missing");
            refused(() -> look("x".repeat(61), null), HttpStatus.BAD_REQUEST, "at most 60");
            refused(() -> look("Us", UUID.randomUUID()), HttpStatus.BAD_REQUEST, "Unknown image");
            refused(() -> travelMaps.placeParty(player, sessionId, travelId, new PlacePartyCommand(1, null, null)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> travelParties.setLook(player, sessionId, travelId, new PartyLookCommand("Us", null, null)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            assertThat(land(gm).parties().getFirst()).isEqualTo(unplaced(travelId));
        }

        @ParameterizedTest
        @ValueSource(ints = {-1, 6})
        void exploresNoFurtherThanFiveHexes(int around) {
            refused(() -> travelMaps.setRules(gm, sessionId, travelId, new TravelRules(around, null, null)),
                    HttpStatus.BAD_REQUEST, "At most 5");
        }

        @Test
        void howFarIsExplored_thePlayersAreNotTold() {
            show();
            assertThat(filter.forPlayers(travelMaps.setRules(gm, sessionId, travelId, new TravelRules(2, null, null)))).isNull();
            assertThat(land(player).rules()).isNull();
            refused(() -> travelMaps.setRules(player, sessionId, travelId, new TravelRules(2, null, null)),
                    HttpStatus.FORBIDDEN, "Only the game master");
        }
    }

    @Nested
    class Sites {

        @Test
        void thePlayersLearnOfASiteWithItsHex_withoutWhatIsTheGms() {
            show();
            TravelSiteDto town = site(MIDDLE, false, boardId);
            BoardEvent added = save(town);
            assertThat(added.travelChange().sites()).containsExactly(town);
            assertThat(land(gm).sites()).containsExactly(town);
            assertThat(filter.forPlayers(added)).as("not explored").isNull();
            assertThat(land(player).sites()).isEmpty();

            TravelChange learned = heard(explore(true, MIDDLE));

            TravelSiteDto known = new TravelSiteDto(town.id(), MIDDLE, TravelSiteType.CAVE, "Smugglers' cave",
                    "A narrow opening", null, false, null, 0);
            assertThat(learned.sites()).containsExactly(known);
            assertThat(land(player).sites()).containsExactly(known);
            assertThat(heard(explore(false, MIDDLE)).sitesGone()).containsExactly(town.id());
        }

        @Test
        void aHiddenOneIsNeverTheirs_untilTheGmShowsIt() {
            show();
            explore(true, MIDDLE);
            TravelSiteDto cave = site(MIDDLE, true, null);
            assertThat(filter.forPlayers(save(cave))).isNull();
            assertThat(land(player).sites()).isEmpty();

            TravelSiteDto shown = with(cave, MIDDLE, false);
            assertThat(heard(hide(cave, false)).sites()).containsExactly(shown.forPlayers());

            assertThat(heard(hide(cave, true)).sitesGone()).as("hidden again").containsExactly(cave.id());
            assertThat(filter.forPlayers(travelMaps.removeSite(gm, sessionId, travelId,
                    new RemoveSiteCommand(cave.id())))).as("one they never saw").isNull();
        }

        @Test
        void aChangeOnlyInTheGmsText_isNoNewsToThePlayers() {
            show();
            explore(true, MIDDLE);
            TravelSiteDto cave = site(MIDDLE, false, null);
            save(cave);
            hide(cave, false);

            assertThat(filter.forPlayers(save(new TravelSiteDto(cave.id(), MIDDLE, cave.type(), cave.name(),
                    cave.playerText(), "Eight at night", false, boardId, 0)))).isNull();
        }

        @Test
        void movedOutOfWhatTheyKnow_orRemoved_itIsGoneForThem_andComesBackWithItsId() {
            show();
            explore(true, MIDDLE);
            TravelSiteDto cave = site(MIDDLE, false, null);
            save(cave);
            hide(cave, false);
            assertThat(heard(move(cave, CORNER)).sitesGone()).containsExactly(cave.id());
            BoardEvent back = move(cave, MIDDLE);
            assertThat(back.travelChange().sites()).containsExactly(with(cave, MIDDLE, true));
            assertThat(filter.forPlayers(back)).as("a move shows them nothing").isNull();
            assertThat(heard(hide(cave, false)).sites()).as("shown by the GM").hasSize(1);

            BoardEvent removed = travelMaps.removeSite(gm, sessionId, travelId, new RemoveSiteCommand(cave.id()));
            assertThat(removed.travelChange().sitesGone()).containsExactly(cave.id());
            assertThat(heard(removed).sitesGone()).containsExactly(cave.id());
            assertThat(land(gm).sites()).isEmpty();

            assertThat(heard(save(cave)).sites()).as("the removal undone").hasSize(1);
        }

        /** As when the hex a site goes back to is explored just before its move is taken back. */
        @Test
        void aHiddenOneMovedBetweenExploredHexes_staysHidden_untilTheGmShowsIt() {
            show();
            explore(true, MIDDLE, CORNER);
            TravelSiteDto cave = site(MIDDLE, true, null);
            save(cave);

            BoardEvent moved = moveBack(cave, CORNER);

            assertThat(moved.travelChange().sites()).containsExactly(with(cave, CORNER, true));
            assertThat(filter.forPlayers(moved)).as("a move shows them nothing").isNull();
            assertThat(heard(hide(cave, false)).sites()).as("shown by the GM").hasSize(1);
            assertThat(heard(move(cave, MIDDLE)).sites()).as("known, so moved before their eyes")
                    .extracting(TravelSiteDto::hex).containsExactly(MIDDLE);
        }

        /** As when the hex is explored, or another GM moves or hides the site, while one types in it. */
        @Test
        void savingWhatIsTypedInOne_neitherMovesNorShowsIt() {
            show();
            TravelSiteDto cave = site(CORNER, false, null);
            save(cave);
            explore(true, MIDDLE);
            move(cave, MIDDLE);

            BoardEvent typed = save(new TravelSiteDto(cave.id(), CORNER, cave.type(), "Dragon's cave", "", "", false,
                    null, 3));

            assertThat(typed.travelChange().sites()).containsExactly(new TravelSiteDto(cave.id(), MIDDLE, cave.type(),
                    "Dragon's cave", "", "", true, null, 0));
            assertThat(filter.forPlayers(typed)).isNull();

            hide(cave, false);
            assertThat(heard(save(with(cave, MIDDLE, true))).sitesGone()).as("but it can hide it")
                    .containsExactly(cave.id());
        }

        @Test
        void aMoveThatHidOneIsTakenBack_andOneTheGmHidStaysHidden() {
            show();
            explore(true, MIDDLE);
            TravelSiteDto cave = site(CORNER, false, null);
            save(cave);
            move(cave, MIDDLE);

            assertThat(moveBack(cave, CORNER).travelChange().sites()).containsExactly(cave);

            hide(cave, true);
            assertThat(move(cave, 3).travelChange().sites()).containsExactly(with(cave, 3, true));
        }

        /** As when another GM shows the site and hides it again, or hides it before the move arrives. */
        @Test
        void aMoveTakenBack_leavesOneHiddenThatAGmHasHiddenSince() {
            show();
            explore(true, MIDDLE);
            TravelSiteDto cave = site(CORNER, false, null);
            save(cave);
            move(cave, MIDDLE);
            hide(cave, false);
            hide(cave, true);

            assertThat(moveBack(cave, CORNER).travelChange().sites()).containsExactly(with(cave, CORNER, true));
            assertThat(heard(explore(true, CORNER)).sites()).as("nor as its hex is explored").isNull();

            TravelSiteDto camp = site(3, false, null);
            save(camp);
            hide(camp, true);
            move(camp, 4);
            assertThat(moveBack(camp, 3).travelChange().sites()).containsExactly(with(camp, 3, true));
        }

        @Test
        void movedOnAndTypedIn_itIsStillShownAsItsMovesAreTakenBack() {
            explore(true, MIDDLE, 3);
            TravelSiteDto cave = site(CORNER, false, null);
            save(cave);
            move(cave, MIDDLE);
            move(cave, 3);
            save(with(cave, 3, true)); // what is typed in it, as the GM's page has it by now

            move(cave, MIDDLE);
            assertThat(moveBack(cave, CORNER).travelChange().sites()).containsExactly(cave);
        }

        @Test
        void oneTakenOffMeanwhile_isNotBroughtBackByAMove_norShownByBeingPutBack() {
            show();
            explore(true, MIDDLE);
            TravelSiteDto cave = site(MIDDLE, true, null);
            save(cave);
            travelMaps.removeSite(gm, sessionId, travelId, new RemoveSiteCommand(cave.id()));

            refused(() -> move(cave, CORNER), HttpStatus.NOT_FOUND, "Site not found");
            refused(() -> hide(cave, false), HttpStatus.NOT_FOUND, "Site not found");
            assertThat(land(gm).sites()).isEmpty();

            assertThat(filter.forPlayers(save(with(cave, MIDDLE, false)))).isNull();
            assertThat(land(gm).sites()).containsExactly(cave);

            travelMaps.removeSite(gm, sessionId, travelId, new RemoveSiteCommand(cave.id()));
            save(with(cave, CORNER, false));
            assertThat(heard(explore(true, CORNER)).sites()).as("nor as its hex is explored").isNull();
        }

        /** As by a page that puts one back long after it was removed: here one the server never heard of. */
        @Test
        void onePutBackThatNobodyKnowsAnyMore_isHiddenWhereverItIs() {
            show();
            TravelSiteDto cave = site(MIDDLE, false, null);

            BoardEvent back = travelMaps.saveSite(gm, sessionId, travelId, cave);

            assertThat(back.travelChange().sites()).containsExactly(with(cave, MIDDLE, true));
            assertThat(heard(explore(true, MIDDLE)).sites()).isNull();
            refused(() -> travelMaps.addSite(gm, sessionId, travelId, cave), HttpStatus.BAD_REQUEST, "already exists");
            refused(() -> travelMaps.addSite(player, sessionId, travelId, site(1, false, null)),
                    HttpStatus.FORBIDDEN, "Only the game master");
        }

        /** As by a page that has not heard that the hex is explored. */
        @Test
        void oneNewInAnExploredHex_isHiddenUntilTheGmShowsIt() {
            show();
            explore(true, MIDDLE);
            TravelSiteDto cave = site(MIDDLE, false, null);

            BoardEvent added = save(cave);

            assertThat(added.travelChange().sites()).containsExactly(with(cave, MIDDLE, true));
            assertThat(filter.forPlayers(added)).isNull();
            assertThat(heard(hide(cave, false)).sites()).hasSize(1);
        }

        @Test
        void oneTheyDidNotKnowWhenItWasRemoved_isPutBackHiddenWhereTheyHaveExploredSince() {
            show();
            TravelSiteDto cave = site(MIDDLE, false, null);
            save(cave);
            travelMaps.removeSite(gm, sessionId, travelId, new RemoveSiteCommand(cave.id()));
            explore(true, MIDDLE);

            BoardEvent back = save(cave);

            assertThat(back.travelChange().sites()).containsExactly(with(cave, MIDDLE, true));
            assertThat(filter.forPlayers(back)).isNull();
        }

        /** As when a page from before hideSite hides one that a move, never saved, would have hidden. */
        @Test
        void oneHiddenBySavingIt_isNotShownByAMoveTakenBack() {
            TravelSiteDto cave = site(CORNER, false, null);
            save(cave);
            explore(true, MIDDLE);
            transactions.executeWithoutResult(move -> {
                move(cave, MIDDLE);
                move.setRollbackOnly();
            });

            save(with(cave, CORNER, true));

            assertThat(moveBack(cave, 3).travelChange().sites()).containsExactly(with(cave, 3, true));
        }

        @Test
        void onesNamedNothing_areNamedAfterWhatTheyAre() {
            TravelSiteDto bare = new TravelSiteDto(UUID.randomUUID(), 3, TravelSiteType.RUIN, " ", null, null, false,
                    null, 0);
            assertThat(save(bare).travelChange().sites().getFirst()).satisfies(site -> {
                assertThat(site.name()).isEqualTo("Ruin");
                assertThat(site.playerText()).isEmpty();
                assertThat(site.gmText()).isEmpty();
            });
        }

        @Test
        void itsMapIsOneOfTheOthersOfTheCampaign_andGoesWithIt() {
            assertThat(save(site(1, false, travelId)).travelChange().sites().getFirst().localMapId()).isNull();
            assertThat(save(site(2, false, UUID.randomUUID())).travelChange().sites().getFirst().localMapId())
                    .isNull();
            TravelSiteDto cave = site(3, false, boardId);
            assertThat(save(cave).travelChange().sites().getFirst().localMapId()).isEqualTo(boardId);

            maps.removeMap(gm, sessionId, boardId);

            assertThat(land(gm).sites()).filteredOn(site -> site.id().equals(cave.id())).singleElement()
                    .extracting(TravelSiteDto::localMapId).isNull();
        }

        @Test
        void whatCannotBeIsRefused() {
            TravelSiteDto cave = site(MIDDLE, false, null);
            save(cave);
            refused(() -> save(site(MIDDLE, false, null)), HttpStatus.BAD_REQUEST, "a site in that hex already");
            refused(() -> save(site(GRID.size(), false, null)), HttpStatus.BAD_REQUEST, "not on the map");
            refused(() -> save(new TravelSiteDto(null, 1, TravelSiteType.CAVE, "", "", "", false, null, 0)),
                    HttpStatus.BAD_REQUEST, "id is required");
            refused(() -> save(new TravelSiteDto(UUID.randomUUID(), 1, null, "", "", "", false, null, 0)),
                    HttpStatus.BAD_REQUEST, "What kind of site");
            refused(() -> save(new TravelSiteDto(UUID.randomUUID(), 1, TravelSiteType.CAVE, "x".repeat(101), "", "",
                    false, null, 0)), HttpStatus.BAD_REQUEST, "at most 100");
            refused(() -> travelMaps.removeSite(gm, sessionId, travelId, new RemoveSiteCommand(UUID.randomUUID())),
                    HttpStatus.NOT_FOUND, "Site not found");
            refused(() -> travelMaps.saveSite(player, sessionId, travelId, site(1, false, null)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            TravelSiteDto den = site(CORNER, false, null);
            save(den);
            refused(() -> move(den, MIDDLE), HttpStatus.BAD_REQUEST, "a site in that hex already");
            refused(() -> move(den, GRID.size()), HttpStatus.BAD_REQUEST, "not on the map");
            refused(() -> travelMaps.moveSite(player, sessionId, travelId, new MoveSiteCommand(den.id(), 1, 0, true)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> travelMaps.hideSite(player, sessionId, travelId, new HideSiteCommand(den.id(), false)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> travelMaps.removeSite(player, sessionId, travelId, new RemoveSiteCommand(cave.id())),
                    HttpStatus.FORBIDDEN, "Only the game master");

            UUID other = maps.addMap(gm, sessionId, new AddMapCommand("The South",
                    new NewTravelMap(8, 6, GridShape.HEX_FLAT, TravelTerrain.PLAIN, null))).mapId();
            refused(() -> travelMaps.saveSite(gm, sessionId, other, cave), HttpStatus.BAD_REQUEST, "already exists");
        }

        /** The players know its id, and one of them may be the GM of another campaign. */
        @Test
        void theIdOfARemovedOneIsNotAnothersToTake_soItCanBePutBack() {
            TravelSiteDto cave = site(CORNER, false, null);
            save(cave);
            travelMaps.removeSite(gm, sessionId, travelId, new RemoveSiteCommand(cave.id()));

            TestCampaign another = TestCampaign.create(sessions, members, snapshots, "Another", "Mallory");
            UUID theirs = maps.addMap(another.gm(), another.sessionId(), new AddMapCommand("Theirs",
                    new NewTravelMap(8, 6, GridShape.HEX_FLAT, TravelTerrain.PLAIN, null))).mapId();
            refused(() -> travelMaps.saveSite(another.gm(), another.sessionId(), theirs, cave),
                    HttpStatus.BAD_REQUEST, "already exists");

            save(cave);
            assertThat(land(gm).sites()).containsExactly(cave);
        }
    }

    @Nested
    class Files {

        @Test
        void aMapFileHasTheSites_butNotThePartyOrTheMapsTheyLeadTo() throws IOException {
            prepare();
            ByteArrayOutputStream file = new ByteArrayOutputStream();
            mapFiles.export(gm, sessionId, travelId, true, true, file);

            UUID copyId = mapFiles.importMap(gm, sessionId, new ByteArrayInputStream(file.toByteArray())).mapId();

            TravelDto copy = board(snapshots, gm, sessionId).maps().stream().filter(map -> map.id().equals(copyId))
                    .findFirst().orElseThrow().travel();
            assertThat(copy.parties()).containsExactly(unplaced(copyId));
            assertThat(copy.explored()).containsOnly(0);
            assertThat(copy.rules().exploredAround()).isEqualTo(2);
            assertThat(copy.sites()).singleElement().satisfies(site -> {
                assertThat(site.gmText()).isEqualTo("Six at night");
                assertThat(site.hidden()).isTrue();
                assertThat(site.localMapId()).isNull();
            });
        }

        @Test
        void aCampaignFileHasTheParty_andTheSitesLeadToTheNewMaps() throws IOException {
            prepare();
            ByteArrayOutputStream file = new ByteArrayOutputStream();
            archives.export(sessionId, file);

            var imported = archives.importArchive(new ByteArrayInputStream(file.toByteArray()), "GM", null);

            ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(),
                    gm.role());
            List<MapBoardDto> copies = board(snapshots, newGm, imported.sessionId()).maps();
            TravelDto copy = copies.getLast().travel();
            assertThat(copy.parties().getFirst().hex()).isEqualTo(MIDDLE);
            assertThat(copy.parties().getFirst().name()).isEqualTo("The company");
            assertThat(copy.parties().getFirst().imageId()).isNotNull().isNotEqualTo(land(gm).parties().getFirst().imageId());
            assertThat(copy.rules().exploredAround()).isEqualTo(2);
            assertThat(copy.explored()).isEqualTo(land(gm).explored());
            assertThat(copy.sites()).singleElement().satisfies(site -> {
                assertThat(site.id()).isNotEqualTo(land(gm).sites().getFirst().id());
                assertThat(site.localMapId()).isEqualTo(copies.getFirst().id());
            });
        }

        private void prepare() {
            travelMaps.setRules(gm, sessionId, travelId, new TravelRules(2, null, null));
            place(MIDDLE);
            look("The company", images.store(gm, sessionId, new MockMultipartFile("file", "wagon.png", "image/png",
                    TestImages.pngBytes("wagon")), ImageType.TOKEN));
            save(site(CORNER, true, boardId));
        }
    }

    /** The first party of a map as the GM has it before it is placed. */
    private static TravelPartyDto unplaced(UUID mapId) {
        return new TravelPartyDto(mapId, TravelPartyKind.PLAYERS, null, "The party", null, false, 0L, List.of());
    }

    private static TravelSiteDto site(int hex, boolean hidden, UUID localMapId) {
        return new TravelSiteDto(UUID.randomUUID(), hex, TravelSiteType.CAVE, "Smugglers' cave", "A narrow opening",
                "Six at night", hidden, localMapId, 0);
    }

    private static TravelSiteDto with(TravelSiteDto site, int hex, boolean hidden) {
        return new TravelSiteDto(site.id(), hex, site.type(), site.name(), site.playerText(), site.gmText(), hidden,
                site.localMapId(), 0);
    }

    /** Adds the site, and after that saves it, as the GM's page does. */
    private BoardEvent save(TravelSiteDto site) {
        return added.add(site.id()) ? travelMaps.addSite(gm, sessionId, travelId, site)
                : travelMaps.saveSite(gm, sessionId, travelId, site);
    }

    private BoardEvent move(TravelSiteDto site, int hex) {
        return travelMaps.moveSite(gm, sessionId, travelId, new MoveSiteCommand(site.id(), hex, 0, false));
    }

    /** Takes back a move that hid the site. */
    private BoardEvent moveBack(TravelSiteDto site, int hex) {
        return travelMaps.moveSite(gm, sessionId, travelId, new MoveSiteCommand(site.id(), hex, 0, true));
    }

    private BoardEvent hide(TravelSiteDto site, boolean hidden) {
        return travelMaps.hideSite(gm, sessionId, travelId, new HideSiteCommand(site.id(), hidden));
    }

    private BoardEvent explore(boolean explored, Integer... hexes) {
        return travelMaps.explore(gm, sessionId, travelId, new ExploreHexesCommand(List.of(hexes), explored));
    }

    private BoardEvent place(Integer hex) {
        return travelMaps.placeParty(gm, sessionId, travelId, new PlacePartyCommand(hex, null, null));
    }

    private BoardEvent look(String name, UUID imageId) {
        return travelParties.setLook(gm, sessionId, travelId, new PartyLookCommand(name, imageId, null));
    }

    private void show() {
        maps.setRevealed(gm, sessionId, travelId, new RevealMapCommand(true));
    }

    /** What the players are told by the event. */
    private TravelChange heard(BoardEvent event) {
        BoardEvent players = filter.forPlayers(event);
        assertThat(players).isNotNull();
        assertThat(players.travelChange().rules()).isNull();
        return players.travelChange();
    }

    private TravelDto land(ParticipantPrincipal viewer) {
        return board(snapshots, viewer, sessionId).maps().stream().filter(map -> map.id().equals(travelId)).findFirst()
                .orElseThrow().travel();
    }
}
