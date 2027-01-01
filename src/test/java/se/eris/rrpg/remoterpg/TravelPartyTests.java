package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelPartyKind;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.domain.TravelWay;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.ExploreHexesCommand;
import se.eris.rrpg.remoterpg.dto.HidePartyCommand;
import se.eris.rrpg.remoterpg.dto.JourneyDto;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.PartyLookCommand;
import se.eris.rrpg.remoterpg.dto.PartyMemberCommand;
import se.eris.rrpg.remoterpg.dto.PartyTimeCommand;
import se.eris.rrpg.remoterpg.dto.PlacePartyCommand;
import se.eris.rrpg.remoterpg.dto.RemovePartyCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.ResourcesRequest;
import se.eris.rrpg.remoterpg.dto.RestDto;
import se.eris.rrpg.remoterpg.dto.RestRequest;
import se.eris.rrpg.remoterpg.dto.RestUndoRequest;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.dto.TravelDto;
import se.eris.rrpg.remoterpg.dto.TravelPartyDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignResources;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.PartyPlayersChanged;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TimeKeeper;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TravelMaps;
import se.eris.rrpg.remoterpg.service.TravelParties;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.web.JourneyController;
import se.eris.rrpg.remoterpg.web.ResourceController;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.UnaryOperator;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Several parties on a travel map: whose PCs are in each, how the in-game time passes for one after another, and the
 * parties of NPCs, which the players know of only where they have explored.
 */
@ApplicationTest
@RecordApplicationEvents
class TravelPartyTests {

    private static final int COLUMNS = 8;
    private static final long HOUR = GameTime.HOUR;
    private static final long MORNING = 8 * HOUR;
    /** How long a hex of plain land takes. */
    private static final long HEX = 2 * HOUR;
    /** The furthest a party may be behind: the end of Day 100 000. */
    private static final long MOST = 100_000 * GameTime.DAY - 1;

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
    TravelParties parties;
    @Autowired
    JourneyController journeys;
    @Autowired
    ResourceController resourceController;
    @Autowired
    CampaignResources resources;
    @Autowired
    TimeKeeper time;
    @Autowired
    TokenCommands tokens;
    @Autowired
    DiceRolls dice;
    @Autowired
    PlayerFilter filter;
    @Autowired
    ArchiveService archives;
    @Autowired
    UndoService undo;
    @Autowired
    JdbcTemplate jdbc;

    TestCampaign campaign;
    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID boardId;
    UUID travelId;
    /** Another party of the players', where the first one is. */
    final UUID scouts = UUID.randomUUID();
    /** A party of NPCs. */
    final UUID riders = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "Parties", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        player = campaign.player();
        boardId = campaign.mapId();
        travelId = maps.addMap(gm, sessionId, new AddMapCommand("The March",
                new NewTravelMap(COLUMNS, 6, GridShape.HEX_POINTY, TravelTerrain.PLAIN, null))).mapId();
        travelMaps.setRules(gm, sessionId, travelId, new TravelRules(0, null, null));
        maps.setRevealed(gm, sessionId, travelId, new RevealMapCommand(true));
        place(null, 8);
    }

    @Nested
    class OfThePlayers {

        @Test
        void aNewOneTakesItsPcsFromTheOthers_andGivesThemBackWhenItGoes() {
            UUID tove = pc("Tove");
            UUID ask = pc("Ask");

            BoardEvent added = add(scouts, List.of(tove, UUID.randomUUID()));

            assertThat(added.travelChange().parties()).as("the first has all in no other, so it did not change")
                    .singleElement().satisfies(party -> assertThat(party.members()).containsExactly(tove));
            assertThat(heard(added).parties()).singleElement().satisfies(party -> {
                assertThat(party.name()).isEqualTo("Scouts");
                assertThat(party.behind()).as("the players may not see the time").isNull();
            });
            UUID others = UUID.randomUUID();
            BoardEvent moved = add(others, List.of(tove, ask));
            assertThat(moved.travelChange().parties()).extracting(TravelPartyDto::id).containsExactly(scouts, others);
            assertThat(party(scouts).members()).isEmpty();

            join(tove, scouts);
            assertThat(party(scouts).members()).containsExactly(tove);
            assertThat(party(others).members()).containsExactly(ask);
            join(ask, null);
            assertThat(party(others).members()).isEmpty();

            BoardEvent gone = remove(scouts);
            assertThat(gone.travelChange().partiesGone()).containsExactly(scouts);
            assertThat(heard(gone).partiesGone()).containsExactly(scouts);
            assertThat(land(player).parties()).extracting(TravelPartyDto::id).containsExactly(travelId, others);
        }

        @Test
        void isToldThePlayersByWhosePcsAreInIt_neverByTheCharactersIds() throws IOException {
            assertThat(board(snapshots, gm, sessionId).maps().getFirst().revealed()).isTrue();
            UUID hidden = maps.addMap(gm, sessionId, new AddMapCommand("Hidden")).mapId();
            UUID tove = tokens.addToken(gm, sessionId, hidden, Dtos.addToken(TokenType.PC, "Tove", "", 70, 70, "#ffffff",
                    player.participantId(), null)).token().characterId();

            BoardEvent added = add(scouts, List.of(tove, pc("Ask")));
            BoardEvent placed = place(scouts, 9);

            for (TravelPartyDto told : List.of(heard(added).parties().getFirst(), heard(placed).parties().getFirst(),
                    land(player).parties().getLast())) {
                assertThat(told.id()).isEqualTo(scouts);
                assertThat(told.members()).isEmpty();
                assertThat(told.players()).containsExactly(player.participantId());
            }
            assertThat(land(player).parties().getFirst().players()).as("the first has those in no other").isEmpty();
            assertThat(party(scouts).players()).as("the GM has the characters").isNull();
            join(tove, null);
            assertThat(heard(remove(scouts)).partiesGone()).containsExactly(scouts);
        }

        @Test
        void haveAPcThatIsPutBackInItsPartyAgain_andLetGoOfThoseGoneOnceTheyAreMany() {
            UUID tove = pc("Tove");
            UUID ask = pc("Ask");
            add(scouts, List.of(tove, ask));
            UUID undoId = UUID.randomUUID();
            tokens.removeToken(gm, sessionId, boardId, new RemoveTokenCommand(token("Ask").id(), undoId));
            join(tove, scouts);
            undo.restore(gm, sessionId, new RestoreCommand(undoId));
            assertThat(party(scouts).members()).containsExactlyInAnyOrder(ask, tove);

            for (int i = 0; i < 100; i++) {
                join(pc("Gone"), scouts);
                tokens.removeToken(gm, sessionId, boardId, new RemoveTokenCommand(token("Gone").id(), null));
            }
            assertThat(party(scouts).members()).hasSizeLessThanOrEqualTo(100).contains(ask, tove);
        }

        @Test
        void tellThePlayersAnewOnceAPcIsSomebodyElses_deletedOrPutBack(ApplicationEvents events) {
            UUID bob = campaign.join(members, "Bob").participantId();
            UUID tove = pc("Tove");
            add(scouts, List.of(tove));
            UUID token = token("Tove").id();

            tokens.assignOwner(gm, sessionId, boardId, new AssignOwnerCommand(token, bob));
            assertThat(playersHeard(events)).containsExactly(bob);
            UUID undoId = UUID.randomUUID();
            tokens.removeToken(gm, sessionId, boardId, new RemoveTokenCommand(token, undoId));
            assertThat(playersHeard(events)).isEmpty();
            undo.restore(gm, sessionId, new RestoreCommand(undoId));
            assertThat(playersHeard(events)).containsExactly(bob);
            members.removeParticipant(gm, null, sessionId, bob);
            assertThat(playersHeard(events)).isEmpty();
        }

        @Test
        void haveAPcAgainThatWasDeletedBeforeItsParty_onceBothArePutBack() {
            UUID tove = pc("Tove");
            add(scouts, List.of(tove));
            UUID undoId = UUID.randomUUID();
            tokens.removeToken(gm, sessionId, boardId, new RemoveTokenCommand(token("Tove").id(), undoId));
            TravelPartyDto before = party(scouts);
            remove(scouts);

            parties.add(gm, sessionId, travelId, before);
            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(party(scouts).members()).containsExactly(tove);
        }

        @Test
        void takeNoPcThatNeverWas_norOneOfAnNpc() {
            UUID orc = tokens.addToken(gm, sessionId, boardId, Dtos.addToken(TokenType.NPC, "Orc", "", 70, 70,
                    "#ffffff", null, null)).token().characterId();
            tokens.removeToken(gm, sessionId, boardId, new RemoveTokenCommand(token("Orc").id(), UUID.randomUUID()));

            add(scouts, List.of(orc, UUID.randomUUID()));

            assertThat(party(scouts).members()).isEmpty();
        }

        @Test
        void tellThePlayersAnew_whenAPcGoesWithItsMap(ApplicationEvents events) {
            UUID tove = pc("Tove");
            add(scouts, List.of(tove));
            UUID another = maps.addMap(gm, sessionId, new AddMapCommand("Another",
                    new NewTravelMap(COLUMNS, 6, GridShape.HEX_POINTY, TravelTerrain.PLAIN, null))).mapId();
            parties.add(gm, sessionId, another, dto(UUID.randomUUID(), null, 8, List.of(tove)));

            maps.removeMap(gm, sessionId, another);
            assertThat(events.stream(PartyPlayersChanged.class)).as("her place there went with that map").isEmpty();

            maps.removeMap(gm, sessionId, boardId);
            assertThat(events.stream(PartyPlayersChanged.class)).singleElement().satisfies(told ->
                    assertThat(told.events()).extracting(BoardEvent::mapId).containsExactly(travelId));
            assertThat(playersHeard(events)).isEmpty();
        }

        @Test
        void tellThePlayersOnceAMap_howeverManyPcsAreOthers(ApplicationEvents events) {
            UUID bob = campaign.join(members, "Bob").participantId();
            List<UUID> pcs = List.of(pc("Tove"), pc("Ask"), pc("Embla"));
            add(scouts, pcs);
            UUID another = maps.addMap(gm, sessionId, new AddMapCommand("Another",
                    new NewTravelMap(COLUMNS, 6, GridShape.HEX_POINTY, TravelTerrain.PLAIN, null))).mapId();
            parties.add(gm, sessionId, another, dto(UUID.randomUUID(), null, 8, pcs));
            for (String name : List.of("Tove", "Ask", "Embla")) {
                tokens.assignOwner(gm, sessionId, boardId, new AssignOwnerCommand(token(name).id(), bob));
            }
            UUID undoId = UUID.randomUUID();
            for (String name : List.of("Tove", "Ask", "Embla")) {
                tokens.removeToken(gm, sessionId, boardId, new RemoveTokenCommand(token(name).id(), undoId));
            }

            events.clear();
            undo.restore(gm, sessionId, new RestoreCommand(undoId));
            members.removeParticipant(gm, null, sessionId, bob);

            assertThat(events.stream(PartyPlayersChanged.class)).hasSize(2).allSatisfy(told -> assertThat(told.events())
                    .extracting(BoardEvent::mapId).containsExactlyInAnyOrder(travelId, another));
        }

        @Test
        void sayNothingToThePlayers_whenThePcIsTheirsStill(ApplicationEvents events) {
            UUID tove = pc("Tove");
            add(scouts, List.of(tove));
            UUID hidden = maps.addMap(gm, sessionId, new AddMapCommand("Hidden", null)).mapId();
            UUID copy = tokens.copyTokens(gm, sessionId, hidden,
                    new CopyTokensCommand(List.of(token("Tove").id()), 70, 70, null)).getFirst().token().id();
            UUID undoId = UUID.randomUUID();

            tokens.removeToken(gm, sessionId, hidden, new RemoveTokenCommand(copy, undoId));
            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(events.stream(PartyPlayersChanged.class)).isEmpty();
        }

        @Test
        void aJourneyIsNotTakenBackUnderAnotherPartySince_withoutTimeEither() {
            add(scouts, List.of());
            JourneyDto first = travel(null, 9, 10);
            JourneyDto second = travel(scouts, 9, 10);

            refused(() -> journeys.undo(sessionId, travelId, first.id(), gm), HttpStatus.CONFLICT,
                    "Another party has traveled since");

            journeys.undo(sessionId, travelId, second.id(), gm);
            journeys.undo(sessionId, travelId, first.id(), gm);
            assertThat(land(player).terrain()[10]).isZero();
        }

        @Test
        void aJourneyIsTakenBack_thoughAnotherPartyThatTraveledSinceIsDeleted() {
            add(scouts, List.of());
            JourneyDto first = travel(null, 9);
            travel(scouts, 9);
            remove(scouts);

            journeys.undo(sessionId, travelId, first.id(), gm);

            assertThat(party(null).hex()).isEqualTo(8);
            assertThat(land(player).terrain()[9]).isZero();
        }

        @Test
        void whatIsTakenBackStaysExploredAroundAnotherParty_evenOnItsWay() {
            add(scouts, List.of());
            JourneyDto first = travel(null, 9, 10);
            journeys.start(sessionId, travelId, route(scouts, 9, 10), gm);

            journeys.undo(sessionId, travelId, first.id(), gm);

            assertThat(party(scouts).hex()).isEqualTo(9);
            assertThat(land(player).terrain()[9]).isEqualTo(TravelTerrain.PLAIN.code());
            assertThat(land(player).terrain()[10]).isZero();
        }

        @Test
        void eachMovesOnItsOwn_andTheyShareWhatIsExplored() {
            add(scouts, List.of());

            BoardEvent placed = place(scouts, 20);

            assertThat(placed.travelChange().explored()).containsExactly(20);
            assertThat(heard(placed).parties()).extracting(TravelPartyDto::id).containsExactly(scouts);
            assertThat(party(null).hex()).isEqualTo(8);
            assertThat(land(player).terrain()[20]).isEqualTo(TravelTerrain.PLAIN.code());

            parties.setLook(gm, sessionId, travelId, new PartyLookCommand(" Wolves ", null, scouts));
            assertThat(party(scouts).name()).isEqualTo("Wolves");
            assertThat(party(null).name()).isEqualTo("The party");
        }

        @Test
        void whatIsSuggestedForOneGoesAsThatOneMoves_orIsGone() {
            add(scouts, List.of());
            suggest(scouts, 9);
            assertThat(land(gm).suggestions()).singleElement()
                    .satisfies(route -> assertThat(route.partyId()).isEqualTo(scouts));

            assertThat(place(null, 10).travelChange().suggestionsGone()).isNull();
            assertThat(place(scouts, 9).travelChange().suggestionsGone()).containsExactly(player.participantId());
            suggest(scouts, 10);
            assertThat(heard(remove(scouts)).suggestionsGone()).containsExactly(player.participantId());
            assertThat(land(gm).suggestions()).isEmpty();
        }

        @Test
        void theFirstStays_andThereIsRoomForSoMany() {
            refused(() -> remove(travelId), HttpStatus.BAD_REQUEST, "first party stays");
            refused(() -> remove(scouts), HttpStatus.NOT_FOUND, "no longer on the map");
            refused(() -> place(scouts, 3), HttpStatus.NOT_FOUND, "no longer on the map");
            add(scouts, List.of());
            refused(() -> add(scouts, List.of()), HttpStatus.BAD_REQUEST, "already exists");
            refused(() -> add(null, List.of()), HttpStatus.BAD_REQUEST, "id is required");
            refused(() -> addAt(COLUMNS * 6), HttpStatus.BAD_REQUEST, "not on the map");
            for (int i = 2; i < 20; i++) {
                add(UUID.randomUUID(), List.of());
            }
            refused(() -> add(UUID.randomUUID(), List.of()), HttpStatus.BAD_REQUEST, "at most 20 parties");
        }

        @Test
        void areTheGmsToChange() {
            add(scouts, List.of());
            refused(() -> parties.add(player, sessionId, travelId, dto(riders, null, 8, null)), HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> parties.remove(player, sessionId, travelId, new RemovePartyCommand(scouts, null)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> parties.join(player, sessionId, travelId, new PartyMemberCommand(List.of(pc("Tove")), scouts)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> parties.hide(player, sessionId, travelId, new HidePartyCommand(scouts, true)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> parties.setBehind(player, sessionId, travelId, new PartyTimeCommand(scouts, 0)),
                    HttpStatus.FORBIDDEN, "Only the game master");
        }

        @Test
        void onlyAPlayersPcIsMoved() {
            add(scouts, List.of());
            refused(() -> join(UUID.randomUUID(), scouts), HttpStatus.NOT_FOUND, "That PC or NPC is in no party");
            refused(() -> join(null, scouts), HttpStatus.NOT_FOUND, "That PC or NPC is in no party");
        }

        @Test
        void aCampaignFileKeepsWhoIsWhere() throws IOException {
            maps.setRevealed(gm, sessionId, boardId, new RevealMapCommand(true));
            UUID tove = pc("Tove");
            keepTime();
            add(scouts, List.of(tove));
            addNpcs(30, true);
            travel(null, 9);
            ByteArrayOutputStream file = new ByteArrayOutputStream();
            archives.export(sessionId, file);

            var imported = archives.importArchive(new ByteArrayInputStream(file.toByteArray()), "GM", null);

            var copy = board(snapshots, new ParticipantPrincipal(imported.participantId(), imported.sessionId(),
                    gm.role()), imported.sessionId());
            UUID newTove = copy.maps().getFirst().tokens().getFirst().characterId();
            assertThat(newTove).isNotEqualTo(tove);
            List<TravelPartyDto> there = copy.maps().getLast().travel().parties();
            assertThat(there).extracting(TravelPartyDto::name).containsExactly("The party", "Scouts", "Riders");
            assertThat(there).extracting(TravelPartyDto::hex).containsExactly(9, 8, 30);
            assertThat(there).extracting(TravelPartyDto::behind).containsExactly(0L, HEX, 0L);
            assertThat(there.getFirst().id()).isEqualTo(copy.maps().getLast().id());
            assertThat(there.get(1).members()).containsExactly(newTove);
            assertThat(there.get(2)).satisfies(party -> {
                assertThat(party.kind()).isEqualTo(TravelPartyKind.NPC);
                assertThat(party.hidden()).isTrue();
            });
        }
    }

    /** A file changed by hand: its travel maps share an id, and one who is no PC is listed in a party. */
    @Test
    void aCraftedCampaignFileComesInWithTheMembersThatCanBe() throws IOException {
        UUID tove = pc("Tove");
        UUID orc = tokens.addToken(gm, sessionId, boardId, Dtos.addToken(TokenType.NPC, "Orc", "", 70, 70, "#ffffff",
                null, null)).token().characterId();
        add(scouts, List.of(tove));
        UUID another = maps.addMap(gm, sessionId, new AddMapCommand("Another",
                new NewTravelMap(COLUMNS, 6, GridShape.HEX_POINTY, TravelTerrain.PLAIN, null))).mapId();
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        archives.export(sessionId, file);

        byte[] listed = edited(file.toByteArray(), json -> json.replaceAll("(\"members\"\\s*:\\s*\\[\\s*)\"" + tove,
                "$1\"" + orc + "\", \"" + tove));
        assertThat(imported(listed).get(1).travel().parties().get(1).members()).hasSize(1);
        byte[] shared = edited(file.toByteArray(), json -> json.replace(another.toString(), travelId.toString()));
        assertThat(imported(shared)).hasSize(3);
    }

    /** Two entries for one map, the later of which does not say who is in the party the first one had the PC in. */
    @Test
    void aPcIsInOnePartyWhateverAFileSays_soThatTheMapIsSaved() throws IOException {
        UUID tove = pc("Tove");
        add(scouts, List.of(tove));
        add(UUID.randomUUID(), List.of());
        UUID another = maps.addMap(gm, sessionId, new AddMapCommand("Another",
                new NewTravelMap(COLUMNS, 6, GridShape.HEX_POINTY, TravelTerrain.PLAIN, null))).mapId();
        parties.add(gm, sessionId, another, dto(UUID.randomUUID(), null, 8, List.of()));
        parties.add(gm, sessionId, another, dto(UUID.randomUUID(), null, 8, List.of(tove)));
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        archives.export(sessionId, file);

        MapBoardDto map = imported(edited(file.toByteArray(), json -> {
            String same = json.replace(another.toString(), travelId.toString());
            int last = same.lastIndexOf("\"parties\"");
            return same.substring(0, last)
                    + same.substring(last).replaceAll("\"members\"\\s*:\\s*\\[\\s*]", "\"members\": null");
        })).getLast();

        assertThat(map.travel().parties()).extracting(party -> party.members().size()).containsExactly(0, 0, 1);
        assertThat(jdbc.queryForObject("select count(*) from travel_map where map_id = ?", Integer.class, map.id()))
                .isEqualTo(1);
    }

    private List<MapBoardDto> imported(byte[] file) throws IOException {
        var in = archives.importArchive(new ByteArrayInputStream(file), "GM", null);
        return board(snapshots, new ParticipantPrincipal(in.participantId(), in.sessionId(), gm.role()),
                in.sessionId()).maps();
    }

    /** The ZIP with its JSON files changed, which has to change something. */
    private static byte[] edited(byte[] zip, UnaryOperator<String> edit) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        boolean changed = false;
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip));
             ZipOutputStream to = new ZipOutputStream(out)) {
            for (ZipEntry entry = in.getNextEntry(); entry != null; entry = in.getNextEntry()) {
                byte[] bytes = in.readAllBytes();
                if (entry.getName().endsWith(".json")) {
                    String json = new String(bytes, StandardCharsets.UTF_8);
                    String after = edit.apply(json);
                    changed |= !after.equals(json);
                    bytes = after.getBytes(StandardCharsets.UTF_8);
                }
                to.putNextEntry(new ZipEntry(entry.getName()));
                to.write(bytes);
                to.closeEntry();
            }
        }
        assertThat(changed).isTrue();
        return out.toByteArray();
    }

    @Nested
    class Time {

        @BeforeEach
        void isKept() {
            keepTime();
            add(scouts, List.of());
        }

        @Test
        void movesOnWithTheOneThatHasComeFurthest() {
            travel(null, 9, 10);
            assertThat(now()).isEqualTo(MORNING + 2 * HEX);
            assertThat(party(null).behind()).isZero();
            assertThat(party(scouts).behind()).isEqualTo(2 * HEX);

            JourneyDto within = travel(scouts, 9);
            assertThat(within.to()).as("the time did not move").isNull();
            assertThat(now()).isEqualTo(MORNING + 2 * HEX);
            assertThat(party(scouts).behind()).isEqualTo(HEX);
            assertThat(log().getLast().note()).isEqualTo("Scouts traveled 1 hex, 2 h (catching up with the time)");

            travel(scouts, 10, 11);
            assertThat(now()).isEqualTo(MORNING + 3 * HEX);
            assertThat(party(scouts).behind()).isZero();
            assertThat(party(null).behind()).isEqualTo(HEX);
        }

        @Test
        void goesBackWithAJourney_butNotWhileAnotherPartyTraveledSince() {
            JourneyDto first = travel(null, 9, 10);
            JourneyDto second = travel(scouts, 9, 10, 11);

            refused(() -> journeys.undo(sessionId, travelId, first.id(), gm), HttpStatus.CONFLICT,
                    "Another party has traveled since");
            journeys.undo(sessionId, travelId, second.id(), gm);
            assertThat(now()).isEqualTo(MORNING + 2 * HEX);
            assertThat(party(scouts).behind()).isEqualTo(2 * HEX);
            assertThat(party(scouts).hex()).isEqualTo(8);
            assertThat(party(null).behind()).isZero();

            journeys.undo(sessionId, travelId, first.id(), gm);
            assertThat(now()).isEqualTo(MORNING);
            assertThat(land(gm).parties()).allSatisfy(party -> assertThat(party.behind()).isZero());
        }

        @Test
        void goesBackWithAJourney_byWhatItTook_onceThePartyThatTraveledSinceIsDeleted() {
            JourneyDto first = travel(null, 9, 10);
            travel(scouts, 9, 10, 11);
            remove(scouts);

            journeys.undo(sessionId, travelId, first.id(), gm);

            assertThat(now()).as("what the scouts were further on stays").isEqualTo(MORNING + HEX);
            assertThat(party(null).behind()).isZero();
        }

        @Test
        void onePartyWaitsForTheOthers_andThatIsTakenBack() {
            travel(null, 9);
            behind(0);
            assertThat(party(scouts).behind()).isZero();
            assertThat(now()).isEqualTo(MORNING + HEX);
            behind(HEX);
            assertThat(party(scouts).behind()).isEqualTo(HEX);

            refused(() -> behind(-1), HttpStatus.BAD_REQUEST, "that far behind");
            refused(() -> behind(Long.MAX_VALUE), HttpStatus.BAD_REQUEST, "that far behind");
        }

        @Test
        void aPartyIsNeverFurtherBehindThanItMayBe() {
            behind(MOST);

            travel(null, 9);

            assertThat(party(scouts).behind()).isEqualTo(MOST);
        }

        /** Those of the party that is gone have the first catch up with where they were. */
        @Test
        void aPartyLeftAloneIsUpWithTheTime() {
            travel(scouts, 9);
            assertThat(party(null).behind()).isEqualTo(HEX);

            remove(scouts);

            assertThat(party(null).behind()).isZero();
        }

        @Test
        void aRestIsForTheOnesInTheParty_andTakesTheTimeTheyAreBehindFirst() {
            UUID tove = pc("Tove");
            pc("Ask");
            join(tove, scouts);
            resources.update(gm, sessionId, new ResourcesRequest(List.of(), List.of(new Rest("Rest", true))));
            time.update(gm, sessionId, new GameTime(true, null, true, 10, null, Map.of("Rest", 180), Map.of()));
            travel(null, 9);

            RestDto rest = resourceController.rest(sessionId, new RestRequest("Rest", travelId, scouts), gm);

            assertThat(rest.names()).containsExactly("Tove");
            assertThat(now()).isEqualTo(MORNING + 3 * HOUR);
            assertThat(party(scouts).behind()).isZero();
            assertThat(party(null).behind()).isEqualTo(HOUR);
            assertThat(resourceController.rest(sessionId, new RestRequest("Rest", travelId, null), gm).names())
                    .containsExactly("Ask");

            resourceController.undoRest(sessionId, new RestUndoRequest(rest.undoId()), gm);
            assertThat(party(scouts).hex()).isEqualTo(8);
            assertThat(now()).isEqualTo(MORNING + 4 * HOUR);
            assertThat(party(scouts).behind()).isEqualTo(4 * HOUR);
            assertThat(party(null).behind()).isZero();
        }

        /** The party may be taken off the map while it travels: the time so far passes all the same. */
        @Test
        void passesForAPartyThatIsGoneBeforeItIsThere() {
            JourneyDto journey = journeys.start(sessionId, travelId, route(scouts, 9, 10), gm);
            remove(scouts);

            JourneyDto over = journeys.on(sessionId, travelId, journey.id(), gm);

            assertThat(over.over()).isTrue();
            assertThat(now()).isEqualTo(MORNING + HEX);
            assertThat(log().getLast().note()).contains("Scouts traveled 1 hex");
            refused(() -> journeys.undo(sessionId, travelId, journey.id(), gm), HttpStatus.CONFLICT, "has moved on");
        }
    }

    @Nested
    class OfNpcs {

        @Test
        void isKnownToThePlayersOnlyWhereTheyHaveExplored_andWhileNotHidden() {
            assertThat(filter.forPlayers(addNpcs(8, true))).as("hidden").isNull();
            assertThat(land(player).parties()).hasSize(1);
            assertThat(heard(hide(false)).parties()).singleElement().satisfies(party -> {
                assertThat(party.id()).isEqualTo(riders);
                assertThat(party.hidden()).isFalse();
            });

            BoardEvent away = place(riders, 30);
            assertThat(away.travelChange().explored()).as("NPCs explore nothing").isNull();
            assertThat(heard(away).partiesGone()).containsExactly(riders);
            assertThat(heard(away).parties()).isNull();
            assertThat(filter.forPlayers(place(riders, 31))).as("out of sight").isNull();
            assertThat(land(player).parties()).extracting(TravelPartyDto::id).containsExactly(travelId);

            BoardEvent found = travelMaps.explore(gm, sessionId, travelId, new ExploreHexesCommand(List.of(31), true));
            assertThat(heard(found).parties()).extracting(TravelPartyDto::hex).containsExactly(31);
            BoardEvent lost = travelMaps.explore(gm, sessionId, travelId, new ExploreHexesCommand(List.of(31), false));
            assertThat(heard(lost).partiesGone()).containsExactly(riders);

            place(riders, 8);
            assertThat(heard(hide(true)).partiesGone()).containsExactly(riders);
        }

        @Test
        void neitherTravelsNorKeepsTime_norHasPlayersPcs() {
            keepTime();
            UUID tove = pc("Tove");
            BoardEvent added = parties.add(gm, sessionId, travelId,
                    dto(riders, TravelPartyKind.NPC, 8, List.of(tove)));
            assertThat(added.travelChange().parties().getFirst().members()).isEmpty();
            refused(() -> travel(riders, 9), HttpStatus.BAD_REQUEST, "Only the players' parties");
            for (UUID unseen : List.of(riders, UUID.randomUUID())) { // hidden, and never there: told the same
                refused(() -> suggest(unseen, 9), HttpStatus.NOT_FOUND, "no longer on the map");
            }
            refused(() -> join(tove, riders), HttpStatus.BAD_REQUEST, "in no party of NPCs");
            refused(() -> parties.setBehind(gm, sessionId, travelId, new PartyTimeCommand(riders, 5)),
                    HttpStatus.BAD_REQUEST, "keeps no time");
            refused(() -> parties.hide(gm, sessionId, travelId, new HidePartyCommand(travelId, true)),
                    HttpStatus.BAD_REQUEST, "always know of their own");

            travel(null, 9);
            assertThat(party(riders).behind()).isZero();
            assertThat(remove(riders).travelChange().parties()).isNull();
        }
    }

    private BoardEvent add(UUID id, List<UUID> characters) {
        return parties.add(gm, sessionId, travelId, dto(id, null, 8, characters));
    }

    private void addAt(int hex) {
        parties.add(gm, sessionId, travelId, dto(UUID.randomUUID(), null, hex, null));
    }

    private BoardEvent addNpcs(int hex, boolean hidden) {
        return parties.add(gm, sessionId, travelId,
                new TravelPartyDto(riders, TravelPartyKind.NPC, hex, "Riders", null, hidden, null, null));
    }

    private static TravelPartyDto dto(UUID id, TravelPartyKind kind, int hex, List<UUID> characters) {
        return new TravelPartyDto(id, kind, hex, "Scouts", null, false, null, characters);
    }

    private BoardEvent remove(UUID id) {
        return parties.remove(gm, sessionId, travelId, new RemovePartyCommand(id, null)).getLast();
    }

    private void join(UUID characterId, UUID partyId) {
        parties.join(gm, sessionId, travelId, new PartyMemberCommand(Collections.singletonList(characterId), partyId));
    }

    private BoardEvent hide(boolean hidden) {
        return parties.hide(gm, sessionId, travelId, new HidePartyCommand(riders, hidden));
    }

    private void behind(long seconds) {
        parties.setBehind(gm, sessionId, travelId, new PartyTimeCommand(scouts, seconds));
    }

    private BoardEvent place(UUID partyId, int hex) {
        return travelMaps.placeParty(gm, sessionId, travelId, new PlacePartyCommand(hex, null, partyId));
    }

    private void suggest(UUID partyId, Integer... hexes) {
        travelMaps.suggest(player, sessionId, travelId, route(partyId, hexes));
    }

    private static TravelCommand route(UUID partyId, Integer... hexes) {
        return new TravelCommand(List.of(hexes), TravelWay.FOOT, partyId);
    }

    /** The party goes all the way. */
    private JourneyDto travel(UUID partyId, Integer... hexes) {
        JourneyDto journey = journeys.start(sessionId, travelId, route(partyId, hexes), gm);
        while (!journey.over()) {
            journey = journeys.on(sessionId, travelId, journey.id(), gm);
        }
        return journey;
    }

    /** A PC of Alice's: its character. */
    private UUID pc(String name) {
        TokenDto token = tokens.addToken(gm, sessionId, boardId,
                Dtos.addToken(TokenType.PC, name, "", 70, 70, "#ffffff", player.participantId(), null)).token();
        return token.characterId();
    }

    /** The first token called so. */
    private TokenDto token(String name) {
        return board(snapshots, gm, sessionId).maps().getFirst().tokens().stream()
                .filter(token -> token.label().equals(name)).findFirst().orElseThrow();
    }

    /** The players whose PCs are in the party, as the players were told last. */
    private List<UUID> playersHeard(ApplicationEvents events) {
        return heard(events.stream(PartyPlayersChanged.class).toList().getLast().events().getFirst())
                .parties().getFirst().players();
    }

    private void keepTime() {
        time.update(gm, sessionId, new GameTime(true, null, true, 10, null, Map.of(), Map.of()));
    }

    private long now() {
        return board(snapshots, gm, sessionId).settings().time().now();
    }

    private List<RollDto> log() {
        return dice.visibleTo(player, sessionId, false);
    }

    private TravelPartyDto party(UUID id) {
        return land(gm).parties().stream().filter(party -> party.id().equals(id == null ? travelId : id)).findFirst()
                .orElseThrow();
    }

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
