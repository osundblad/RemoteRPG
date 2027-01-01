package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelPartyKind;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddToPartyCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.BringToPartyCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.PartyMemberCommand;
import se.eris.rrpg.remoterpg.dto.PlacePartyCommand;
import se.eris.rrpg.remoterpg.dto.RemovePartyCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.ResourcesRequest;
import se.eris.rrpg.remoterpg.dto.RestRequest;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TravelPartyDto;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignResources;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.MapFileService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.PartyPeople;
import se.eris.rrpg.remoterpg.service.PartyPlayersChanged;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TravelMaps;
import se.eris.rrpg.remoterpg.service.TravelParties;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.web.ResourceController;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.IntStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The PCs and NPCs the GM keeps in the parties of a travel map: adding them, bringing them from other maps, moving and
 * deleting them, and what the players are told of them.
 */
@ApplicationTest
@RecordApplicationEvents
class PartyPeopleTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    MapFileService mapFiles;
    @Autowired
    TravelMaps travelMaps;
    @Autowired
    TravelParties parties;
    @Autowired
    PartyPeople people;
    @Autowired
    TokenCommands tokens;
    @Autowired
    UndoService undo;
    @Autowired
    CampaignResources resources;
    @Autowired
    ResourceController resourceController;
    @Autowired
    DiceRolls dice;
    @Autowired
    ArchiveService archives;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID boardId;
    UUID travelId;
    /** Another party of the players'. */
    final UUID scouts = UUID.randomUUID();
    /** A party of NPCs, which the players see. */
    final UUID riders = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "People", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        player = campaign.player();
        boardId = campaign.mapId();
        travelId = maps.addMap(gm, sessionId, new AddMapCommand("The March",
                new NewTravelMap(8, 6, GridShape.HEX_POINTY, TravelTerrain.PLAIN, null))).mapId();
        maps.setRevealed(gm, sessionId, travelId, new RevealMapCommand(true));
        travelMaps.placeParty(gm, sessionId, travelId, new PlacePartyCommand(8, null, null));
        party(scouts, TravelPartyKind.PLAYERS, List.of());
        party(riders, TravelPartyKind.NPC, List.of());
    }

    @Nested
    class Adding {

        @Test
        void aNewNpcIsInTheParty_hiddenFromThePlayers() {
            List<BoardEvent> events = people.add(gm, sessionId, travelId, adding(scouts, TokenType.NPC, "Guide", null));

            TokenDto guide = events.getFirst().token();
            assertThat(guide.revealed()).isFalse();
            assertThat(events.getLast().travelChange().parties()).singleElement()
                    .satisfies(party -> assertThat(party.members()).containsExactly(guide.characterId()));
            assertThat(events).as("what the players hear").allSatisfy(e -> assertThat(filter.forPlayers(e)).isNull());
            assertThat(travel(gm).tokens()).extracting(TokenDto::label).containsExactly("Guide");
            assertThat(travel(player).tokens()).isEmpty();
        }

        @Test
        void aNewPcThatNobodyControlsIsSeenByThePlayers_withoutItsCharacter() {
            List<BoardEvent> events = people.add(gm, sessionId, travelId, adding(scouts, TokenType.PC, "Bo", null));

            BoardEvent heard = filter.forPlayers(events.getFirst());
            assertThat(heard).isNotNull();
            assertThat(heard.token().characterId()).isNull();
            TravelPartyDto party = partyOf(player, scouts);
            assertThat(party.tokens()).containsExactly(heard.token().id());
            assertThat(party.members()).isEmpty();
            assertThat(party.players()).isEmpty();
            assertThat(partyOf(player, travelId).tokens()).as("the first has those in no other").isEmpty();
        }

        @Test
        void isForTheGmsAlone_onATravelMap_andPcsAreInNoPartyOfNpcs() {
            refused(() -> people.add(player, sessionId, travelId, adding(null, TokenType.PC, "Bo", null)),
                    HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> people.add(gm, sessionId, boardId, adding(null, TokenType.PC, "Bo", null)),
                    HttpStatus.BAD_REQUEST, "only be done on a travel map");
            refused(() -> people.add(gm, sessionId, travelId, adding(riders, TokenType.PC, "Bo", null)),
                    HttpStatus.BAD_REQUEST, "in no party of NPCs");
            refused(() -> people.add(gm, sessionId, travelId, adding(UUID.randomUUID(), TokenType.NPC, "Orc", null)),
                    HttpStatus.NOT_FOUND, "no longer on the map");
            refused(() -> people.add(gm, sessionId, travelId, new AddToPartyCommand(null, null)),
                    HttpStatus.BAD_REQUEST, "Token type is required");
            assertThat(travel(gm).tokens()).isEmpty();
        }

        @Test
        void isRefusedOnceThePartyIsFull_butNotForPcsThatPlayersControl() {
            IntStream.range(0, 50).forEach(i -> npc(riders, "Orc " + i));

            refused(() -> npc(riders, "Orc 51"), HttpStatus.BAD_REQUEST, "at most 50");
            UUID more = npc(null, "Late").characterId();
            refused(() -> join(riders, more), HttpStatus.BAD_REQUEST, "at most 50");

            IntStream.range(0, 50).forEach(i -> npc(scouts, "Porter " + i));
            people.add(gm, sessionId, travelId, adding(scouts, TokenType.PC, "Tove", player.participantId()));
            assertThat(partyOf(gm, scouts).members()).hasSize(51);
        }
    }

    @Nested
    class Bringing {

        @Test
        void theSameCharacterIsInThePartyToo_andStaysOnItsMap() {
            TokenDto orc = onBoard(TokenType.NPC, "Orc", null);
            tokens.setTokenRevealed(gm, sessionId, boardId, new RevealTokenCommand(orc.id(), true));

            List<BoardEvent> events = bring(riders, orc.id());

            assertThat(events.getFirst().token().characterId()).isEqualTo(orc.characterId());
            assertThat(events.getFirst().token().revealed()).as("hidden, as every NPC that comes to a map").isFalse();
            assertThat(partyOf(gm, riders).members()).containsExactly(orc.characterId());
            assertThat(boardOf(gm, boardId).tokens()).extracting(TokenDto::label).containsExactly("Orc");
            assertThat(bring(scouts, orc.id())).as("who is there already stays where they are").isEmpty();
            assertThat(partyOf(gm, riders).members()).containsExactly(orc.characterId());
        }

        @Test
        void twoTokensOfACharacterAreOnePerson_andPcsAreInNoPartyOfNpcs() {
            TokenDto bo = onBoard(TokenType.PC, "Bo", null);
            refused(() -> bring(riders, bo.id()), HttpStatus.BAD_REQUEST, "in no party of NPCs");

            assertThat(bring(null, bo.id(), bo.id())).filteredOn(e -> e.token() != null).hasSize(1);
            assertThat(travel(player).tokens()).extracting(TokenDto::label).containsExactly("Bo");
        }

        @Test
        void tokensOfAnotherCampaignAreNotFound() {
            TestCampaign other = TestCampaign.create(sessions, members, snapshots, "Others", "Bob");
            TokenDto theirs = tokens.addToken(other.gm(), other.sessionId(), other.mapId(),
                    Dtos.addToken(TokenType.NPC, "Theirs", "", 70, 70, "#ffffff", null, null)).token();

            assertThat(bring(null, theirs.id())).isEmpty();
            assertThat(travel(gm).tokens()).isEmpty();
            refused(() -> people.bring(gm, sessionId, travelId,
                    new BringToPartyCommand(null, java.util.Collections.singletonList(null))), HttpStatus.BAD_REQUEST,
                    "Token id is required");
            refused(() -> people.bring(player, sessionId, travelId, new BringToPartyCommand(null, List.of())),
                    HttpStatus.FORBIDDEN, "Only the game master");
        }
    }

    @Nested
    class Showing {

        @Test
        void thePlayersSeeAnNpcOfTheirPartyOnceTheGmShowsIt(ApplicationEvents events) {
            TokenDto guide = npc(scouts, "Guide");

            BoardEvent shown = reveal(guide, true);

            assertThat(filter.forPlayers(shown)).isNotNull();
            assertThat(travel(player).tokens()).extracting(TokenDto::label).containsExactly("Guide");
            assertThat(partyOf(player, scouts).tokens()).containsExactly(guide.id());
            assertThat(events.stream(PartyPlayersChanged.class)).as("the players are told which party").isNotEmpty();

            reveal(guide, false);
            assertThat(travel(player).tokens()).isEmpty();
            assertThat(partyOf(player, scouts).tokens()).isEmpty();
        }

        @Test
        void nobodyInAPartyOfNpcsIsEverShown_norThatThereIsSomebody() {
            TokenDto orc = npc(riders, "Orc");

            refused(() -> reveal(orc, true), HttpStatus.BAD_REQUEST, "never told who is in a party of NPCs");
            assertThat(travel(player).tokens()).isEmpty();
            assertThat(travel(player).travel().parties()).allSatisfy(party -> {
                assertThat(party.members()).isEmpty();
                assertThat(party.tokens()).isEmpty();
            });
        }

        @Test
        void anNpcThatMovesIsHiddenAgain() {
            TokenDto guide = npc(scouts, "Guide");
            reveal(guide, true);

            List<BoardEvent> moved = join(riders, guide.characterId());

            assertThat(moved).hasSize(2);
            assertThat(filter.forPlayers(moved.getFirst())).as("gone, to the players").isNotNull()
                    .extracting(BoardEvent::type).isEqualTo(EventType.TOKEN_REMOVED);
            assertThat(travel(player).tokens()).isEmpty();
            assertThat(partyOf(gm, riders).members()).containsExactly(guide.characterId());
            join(null, guide.characterId());
            assertThat(travel(gm).tokens()).singleElement().extracting(TokenDto::revealed).isEqualTo(false);
        }
    }

    @Nested
    class Deleting {

        @Test
        void isUndone_backIntoTheParty() {
            TokenDto orc = npc(riders, "Orc");
            UUID undoId = UUID.randomUUID();

            tokens.removeToken(gm, sessionId, travelId, new RemoveTokenCommand(orc.id(), undoId));
            assertThat(travel(gm).tokens()).isEmpty();

            undo.restore(gm, sessionId, new RestoreCommand(undoId));
            assertThat(travel(gm).tokens()).extracting(TokenDto::id).containsExactly(orc.id());
            assertThat(partyOf(gm, riders).members()).containsExactly(orc.characterId());
        }

        /** Its party may have gone over to NPCs meanwhile: the one who comes back is hidden there. */
        @Test
        void comesBackHiddenWhereThePlayersKnowNobody() {
            TokenDto guide = npc(scouts, "Guide");
            reveal(guide, true);
            UUID undoId = UUID.randomUUID();
            tokens.removeToken(gm, sessionId, travelId, new RemoveTokenCommand(guide.id(), undoId));
            UUID band = UUID.randomUUID();
            party(band, TravelPartyKind.NPC, List.of(guide.characterId()));
            assertThat(partyOf(gm, band).members()).containsExactly(guide.characterId());

            List<BoardEvent> back = undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(back).allSatisfy(e -> assertThat(filter.forPlayers(e)).isNull());
            assertThat(travel(player).tokens()).isEmpty();
        }

        @Test
        void aPartyOfNpcsGoesWithThoseInIt_andComesBackWithThem() {
            TokenDto orc = npc(riders, "Orc");
            TravelPartyDto before = partyOf(gm, riders);
            UUID undoId = UUID.randomUUID();

            List<BoardEvent> gone = parties.remove(gm, sessionId, travelId, new RemovePartyCommand(riders, undoId));

            assertThat(gone).extracting(BoardEvent::type).containsExactly(EventType.TOKEN_REMOVED,
                    EventType.TRAVEL_CHANGED);
            assertThat(filter.forPlayers(gone.getFirst())).as("not even that somebody was in it").isNull();
            assertThat(travel(gm).tokens()).isEmpty();

            parties.add(gm, sessionId, travelId, before);
            undo.restore(gm, sessionId, new RestoreCommand(undoId));
            assertThat(partyOf(gm, riders)).isEqualTo(before);
            assertThat(travel(gm).tokens()).extracting(TokenDto::id).containsExactly(orc.id());
        }

        @Test
        void thoseOfAPlayersPartyJoinTheFirst() {
            npc(scouts, "Guide");

            parties.remove(gm, sessionId, travelId, new RemovePartyCommand(scouts, null));

            assertThat(travel(gm).tokens()).extracting(TokenDto::label).containsExactly("Guide");
        }

        @Test
        void isNotForThePlayers_whoMayStillRenameTheirOwn() {
            TokenDto tove = people.add(gm, sessionId, travelId,
                    adding(null, TokenType.PC, "Tove", player.participantId())).getFirst().token();

            refused(() -> tokens.removeToken(player, sessionId, travelId, new RemoveTokenCommand(tove.id(), null)),
                    HttpStatus.BAD_REQUEST, "travel map");
            BoardEvent renamed = tokens.updateToken(player, sessionId, travelId,
                    new UpdateTokenCommand(tove.id(), "Tove the Tall", "#112233", null, 2.0));
            assertThat(renamed.token().label()).isEqualTo("Tove the Tall");
            assertThat(renamed.token().x()).isZero();

            tokens.assignOwner(gm, sessionId, travelId, new AssignOwnerCommand(tove.id(), null));
            refused(() -> tokens.updateToken(player, sessionId, travelId,
                    new UpdateTokenCommand(tove.id(), "Mine", "#112233", null, 1.0)), HttpStatus.FORBIDDEN, "");
        }
    }

    @Nested
    class Resting {

        @Test
        void ofNobodyThePlayersSeeIsALineForTheGmsAlone() {
            resources.update(gm, sessionId, new ResourcesRequest(List.of(), List.of(new Rest("Rest", true))));
            npc(scouts, "Spy");
            resourceController.rest(sessionId, new RestRequest("Rest", travelId, scouts), gm);

            assertThat(dice.visibleTo(player, sessionId, false)).isEmpty();
            assertThat(dice.visibleTo(gm, sessionId, false)).hasSize(1);
        }

        @Test
        void theNpcsOfAPlayersPartyRestToo_andTheLogNamesThoseThePlayersSee() {
            resources.update(gm, sessionId, new ResourcesRequest(List.of(), List.of(new Rest("Rest", true))));
            people.add(gm, sessionId, travelId, adding(scouts, TokenType.PC, "Bo", null));
            npc(scouts, "Spy");
            reveal(npc(scouts, "Guide"), true);
            npc(riders, "Orc");

            var rest = resourceController.rest(sessionId, new RestRequest("Rest", travelId, scouts), gm);

            assertThat(rest.names()).containsExactly("Bo", "Guide", "Spy");
            assertThat(dice.visibleTo(player, sessionId, false).getLast().note()).isEqualTo("Rest: Bo, Guide");
            refused(() -> resourceController.rest(sessionId, new RestRequest("Rest", travelId, riders), gm),
                    HttpStatus.BAD_REQUEST, "nobody to rest");
        }
    }

    @Nested
    class InFiles {

        @Test
        void anArchiveKeepsThemInTheirParties() throws IOException {
            reveal(npc(scouts, "Guide"), true);
            npc(riders, "Orc");
            ByteArrayOutputStream file = new ByteArrayOutputStream();
            archives.export(sessionId, file);

            var in = archives.importArchive(new ByteArrayInputStream(file.toByteArray()), "GM", null);

            MapBoardDto copy = board(snapshots, new ParticipantPrincipal(in.participantId(),
                            in.sessionId(), gm.role()), in.sessionId()).maps().stream()
                    .filter(map -> map.travel() != null).findFirst().orElseThrow();
            assertThat(copy.tokens()).extracting(TokenDto::label).containsExactlyInAnyOrder("Guide", "Orc");
            assertThat(copy.travel().parties()).filteredOn(party -> party.kind() == TravelPartyKind.NPC)
                    .singleElement().satisfies(party -> assertThat(party.members()).containsExactly(
                            copy.tokens().stream().filter(t -> t.label().equals("Orc")).findFirst().orElseThrow()
                                    .characterId()));
        }

        @Test
        void aMapsOwnFileLeavesThemOut() throws IOException {
            npc(riders, "Orc");
            ByteArrayOutputStream file = new ByteArrayOutputStream();
            mapFiles.export(gm, sessionId, travelId, true, true, file);

            UUID copy = mapFiles.importMap(gm, sessionId, new ByteArrayInputStream(file.toByteArray())).mapId();

            assertThat(boardOf(gm, copy).tokens()).isEmpty();
            assertThat(boardOf(gm, copy).travel().parties()).allSatisfy(p -> assertThat(p.members()).isEmpty());
        }
    }

    /** A character is in the parties of a map once, however it came back there. */
    @Nested
    class AddedAgainBeforeAnUndo {

        @Test
        void isThereOnce_andStaysOutOfThePartyOfNpcsWhileThePlayersSeeIt() {
            TokenDto orc = onBoard(TokenType.NPC, "Orc", null);
            bring(riders, orc.id());
            TravelPartyDto before = partyOf(gm, riders);
            UUID undoId = UUID.randomUUID();
            parties.remove(gm, sessionId, travelId, new RemovePartyCommand(riders, undoId));
            TokenDto again = bring(null, orc.id()).getFirst().token();
            reveal(again, true);

            parties.add(gm, sessionId, travelId, before);
            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(travel(gm).tokens()).extracting(TokenDto::id).containsExactly(again.id());
            assertThat(partyOf(gm, riders).members()).isEmpty();
            assertThat(travel(player).tokens()).hasSize(1); // in the players' party, as the GM had it
        }

        @Test
        void isHiddenAndDeletedWithThePartyItMovesTo() {
            TokenDto guide = onBoard(TokenType.NPC, "Guide", null);
            TokenDto first = bring(scouts, guide.id()).getFirst().token();
            reveal(first, true);
            UUID undoId = UUID.randomUUID();
            tokens.removeToken(gm, sessionId, travelId, new RemoveTokenCommand(first.id(), undoId));
            reveal(bring(scouts, guide.id()).getFirst().token(), true);
            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            join(riders, guide.characterId());
            assertThat(travel(player).tokens()).isEmpty();
            parties.remove(gm, sessionId, travelId, new RemovePartyCommand(riders, null));
            assertThat(travel(gm).tokens()).isEmpty();
        }

        @Test
        void isRefusedWhereThePartyOfNpcsIsFullByNow() {
            UUID undoId = UUID.randomUUID();
            TokenDto orc = npc(riders, "Orc");
            tokens.removeToken(gm, sessionId, travelId, new RemoveTokenCommand(orc.id(), undoId));
            IntStream.range(0, 50).forEach(i -> npc(riders, "More " + i));
            refused(() -> undo.restore(gm, sessionId, new RestoreCommand(undoId)), HttpStatus.BAD_REQUEST,
                    "at most 50");

            tokens.removeToken(gm, sessionId, travelId, new RemoveTokenCommand(travel(gm).tokens().getFirst().id(), null));
            undo.restore(gm, sessionId, new RestoreCommand(undoId)); // it was kept
            assertThat(partyTokens(riders)).hasSize(50).contains("Orc");
        }
    }

    @Nested
    class AnArchiveChangedByHand {

        @Test
        void hasEachCharacterOnce_andNobodyAmongNpcsIsShown() throws IOException {
            npc(riders, "Orc");

            MapBoardDto seen = importedAsThePlayersSeeIt(map -> {
                ArrayNode all = (ArrayNode) map.path("tokens");
                ObjectNode twin = ((ObjectNode) all.get(0).deepCopy()).put("revealed", true).put("label", "Twin")
                        .put("id", UUID.randomUUID().toString());
                all.add(twin).add(twin.deepCopy().put("type", "PC").put("label", "Disguised"));
            });

            assertThat(seen.tokens()).isEmpty();
            assertThat(seen.travel().parties()).allSatisfy(party -> assertThat(party.tokens()).isEmpty());
        }

        @Test
        void hasNoMoreInAPartyOfNpcsThanItTakes() throws IOException {
            npc(riders, "Orc");
            UUID campaign = imported(map -> {
                ArrayNode all = (ArrayNode) map.path("tokens");
                ArrayNode members = (ArrayNode) map.path("travel").path("parties").get(2).path("members");
                for (int i = 0; i < 60; i++) {
                    String character = UUID.randomUUID().toString();
                    all.add(((ObjectNode) all.get(0).deepCopy()).put("characterId", character)
                            .put("id", UUID.randomUUID().toString()));
                    members.add(character);
                }
            }).sessionId();

            MapBoardDto copy = travelOf(board(snapshots, new ParticipantPrincipal(gm.participantId(), campaign,
                    gm.role()), campaign));
            assertThat(copy.tokens()).hasSize(61);
            assertThat(copy.travel().parties().get(2).members()).hasSize(50);
        }

        private MapBoardDto importedAsThePlayersSeeIt(Consumer<JsonNode> change) throws IOException {
            ParticipantPrincipal theirs = imported(change);
            return travelOf(board(snapshots, theirs, theirs.sessionId(), true));
        }

        /** The GM of a campaign made from this one's archive, its travel map changed. */
        private ParticipantPrincipal imported(Consumer<JsonNode> change) throws IOException {
            ByteArrayOutputStream file = new ByteArrayOutputStream();
            archives.export(sessionId, file);
            ByteArrayOutputStream changed = new ByteArrayOutputStream();
            try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(file.toByteArray()));
                 ZipOutputStream out = new ZipOutputStream(changed)) {
                for (ZipEntry entry = in.getNextEntry(); entry != null; entry = in.getNextEntry()) {
                    byte[] bytes = in.readAllBytes();
                    if (entry.getName().endsWith(".json")) {
                        JsonNode root = JsonMapper.shared().readTree(bytes);
                        for (JsonNode map : root.path("maps")) {
                            if (map.path("travel").isObject()) {
                                change.accept(map);
                            }
                        }
                        bytes = JsonMapper.shared().writeValueAsBytes(root);
                    }
                    out.putNextEntry(new ZipEntry(entry.getName()));
                    out.write(bytes);
                }
            }
            var joined = archives.importArchive(new ByteArrayInputStream(changed.toByteArray()), "GM", null);
            return new ParticipantPrincipal(joined.participantId(), joined.sessionId(), gm.role());
        }

        private static MapBoardDto travelOf(BoardSnapshot board) {
            return board.maps().stream().filter(map -> map.travel() != null).findFirst().orElseThrow();
        }
    }

    @Nested
    class GoingAlongToAnotherMap {

        @Test
        void isTheSameCharacter_andAnNpcArrivesHidden_alsoOneThePlayersSeeInTheParty() {
            TokenDto guide = npc(travelId, "Guide");
            reveal(guide, true);

            tokens.copyTokens(gm, sessionId, boardId, Dtos.copyTokens(List.of(guide.id()), 35, 35));

            assertThat(boardOf(gm, boardId).tokens()).singleElement().satisfies(copy -> {
                assertThat(copy.characterId()).isEqualTo(guide.characterId());
                assertThat(copy.revealed()).isFalse();
            });
            assertThat(boardOf(player, boardId).tokens()).isEmpty();
            assertThat(travel(gm).tokens()).extracting(TokenDto::label).containsExactly("Guide");
        }
    }

    /** Who is in the party, by name, as the GM has it. */
    private List<String> partyTokens(UUID party) {
        List<UUID> members = partyOf(gm, party).members();
        return travel(gm).tokens().stream().filter(token -> members.contains(token.characterId()))
                .map(TokenDto::label).toList();
    }

    private void party(UUID id, TravelPartyKind kind, List<UUID> characters) {
        parties.add(gm, sessionId, travelId, new TravelPartyDto(id, kind, 8, "Scouts", null, false, null, characters));
    }

    private static AddToPartyCommand adding(UUID party, TokenType type, String name, UUID owner) {
        return new AddToPartyCommand(party, Dtos.addToken(type, name, "", 0, 0, "#ffffff", owner, null));
    }

    private TokenDto npc(UUID party, String name) {
        return people.add(gm, sessionId, travelId, adding(party, TokenType.NPC, name, null)).getFirst().token();
    }

    private TokenDto onBoard(TokenType type, String name, UUID owner) {
        return tokens.addToken(gm, sessionId, boardId, Dtos.addToken(type, name, "", 70, 70, "#ffffff", owner, null))
                .token();
    }

    private List<BoardEvent> bring(UUID party, UUID... tokenIds) {
        return people.bring(gm, sessionId, travelId, new BringToPartyCommand(party, List.of(tokenIds)));
    }

    private List<BoardEvent> join(UUID party, UUID character) {
        return parties.join(gm, sessionId, travelId, new PartyMemberCommand(List.of(character), party));
    }

    private BoardEvent reveal(TokenDto token, boolean revealed) {
        return tokens.setTokenRevealed(gm, sessionId, travelId, new RevealTokenCommand(token.id(), revealed));
    }

    private MapBoardDto travel(ParticipantPrincipal viewer) {
        return boardOf(viewer, travelId);
    }

    private MapBoardDto boardOf(ParticipantPrincipal viewer, UUID mapId) {
        return board(snapshots, viewer, sessionId).maps().stream().filter(map -> map.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    private TravelPartyDto partyOf(ParticipantPrincipal viewer, UUID id) {
        return travel(viewer).travel().parties().stream().filter(party -> party.id().equals(id)).findFirst()
                .orElseThrow();
    }
}
