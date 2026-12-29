package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.TravelEncounter;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.domain.TravelVegetation;
import se.eris.rrpg.remoterpg.domain.TravelWay;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EncounterDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.PlacePartyCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.dto.TravelDto;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TravelMaps;
import se.eris.rrpg.remoterpg.web.JourneyController;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** What the party would meet on its way over a travel map: rolled on the campaign's tables, for the GMs alone. */
@ApplicationTest
class EncounterTests {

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
    JourneyController controller;
    @Autowired
    DiceRolls dice;
    @Autowired
    GeneratorService generator;
    @Autowired
    CampaignStats campaignStats;
    @Autowired
    ArchiveService archives;

    private final String owner = "morgan-" + UUID.randomUUID() + "@example.com";
    private ParticipantPrincipal gm;
    private ParticipantPrincipal player;
    private UUID sessionId;
    private UUID travelId;
    private UUID monsters;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Encounters", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        player = campaign.player();
        travelId = maps.addMap(gm, sessionId, new AddMapCommand("The March",
                new NewTravelMap(8, 6, GridShape.HEX_POINTY, TravelTerrain.PLAIN, null))).mapId();
        maps.setRevealed(gm, sessionId, travelId, new RevealMapCommand(true));
        travelMaps.placeParty(gm, sessionId, travelId, new PlacePartyCommand(8, null, null));
        monsters = generator.create(gm, owner, new GeneratorProjectRequest("Monsters", "", false)).id();
        generator.upload(gm, owner, monsters, Map.of("wolves.json5", table("wolves", "5 wolves"),
                "calm.json5", table("calm", " ")), false);
    }

    @Test
    void isRolledOnTheLinkedTable_andOnlyTheGmReadsOfIt_asNobodyMoves() {
        link();
        encounters(anywhere(100, monsters, "wolves"));

        assertThat(roll(9, 10)).containsExactly(new EncounterDto(1, "5 wolves", null),
                new EncounterDto(2, "5 wolves", null));

        assertThat(log(gm)).extracting(RollDto::note).containsExactly(
                "Encounters rolled, after 1 of 2 hexes: 5 wolves; after 2 of 2 hexes: 5 wolves");
        assertThat(log(player)).isEmpty();
        assertThat(land(player).parties().getFirst().hex()).isEqualTo(8);
        assertThat(land(player).rules()).isNull();
    }

    @Test
    void whereTheTableSaysNothing_thereIsNothing() {
        link();
        encounters(anywhere(100, monsters, "calm"));
        assertThat(roll(9)).isEmpty();
        assertThat(log(gm)).isEmpty();
    }

    @Test
    void withoutATable_theGmMakesItUp() {
        encounters(anywhere(100, null, null));
        assertThat(roll(9)).containsExactly(new EncounterDto(1, null, null));
        assertThat(log(gm)).extracting(RollDto::note)
                .containsExactly("Encounters rolled, after 1 of 1 hexes: something");
    }

    /** The campaign's link is what gives its GMs the use of a project: naming one in the map's rules does not. */
    @Test
    void aTableOfAProjectTheCampaignDoesNotLinkTo_isNotRolled() {
        encounters(anywhere(100, monsters, "wolves"));
        assertThat(roll(9)).singleElement().satisfies(met -> {
            assertThat(met.what()).isNull();
            assertThat(met.problem()).contains("wolves").contains("does not link");
        });
    }

    @Test
    void aTableThatIsGone_isToldOf() {
        link();
        encounters(anywhere(100, monsters, "bears"));
        assertThat(roll(9)).singleElement().satisfies(met -> assertThat(met.problem()).contains("no such table"));
    }

    @Test
    void onlyTheGmRolls_forAWayThatCanBeGone_onAMapThePlayersSee() {
        encounters(anywhere(100, null, null));
        TravelCommand next = new TravelCommand(List.of(9), TravelWay.FOOT, null);
        refused(() -> controller.encounters(sessionId, travelId, next, as(player), new MockHttpServletRequest()), HttpStatus.FORBIDDEN,
                "Only the game master");
        refused(() -> roll(30), HttpStatus.BAD_REQUEST, "from hex to hex");
        maps.setRevealed(gm, sessionId, travelId, new RevealMapCommand(false));
        refused(() -> roll(9), HttpStatus.CONFLICT, "Show the map");
    }

    @Test
    void whatIsNoEncounterIsRefused() {
        badEncounters("1 to 100", anywhere(0, null, null));
        badEncounters("1 to 100", anywhere(101, null, null));
        badEncounters("already", anywhere(5, null, null), anywhere(6, null, null));
        badEncounters("not both", new TravelEncounter(TravelTerrain.HILLS, TravelVegetation.FOREST, 5, null, null));
        badEncounters("needs its table project", anywhere(5, null, "wolves"));
        badEncounters("needs its table project", anywhere(5, monsters, null));
        badEncounters("at most 100", anywhere(5, monsters, "x".repeat(101)));
    }

    @Test
    void theyGoWithACampaignFile() throws IOException {
        TravelEncounter wolves = anywhere(20, monsters, "wolves");
        encounters(wolves);
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        archives.export(sessionId, file);

        var imported = archives.importArchive(new ByteArrayInputStream(file.toByteArray()), "GM", null);

        ParticipantPrincipal newGm = new ParticipantPrincipal(imported.participantId(), imported.sessionId(), gm.role());
        assertThat(board(snapshots, newGm, imported.sessionId()).maps().getLast().travel().rules().encounters())
                .containsExactly(wolves);
    }

    private static byte[] table(String name, String result) {
        return "{table: {name: '%s', entries: [{result: '%s'}]}}".formatted(name, result)
                .getBytes(StandardCharsets.UTF_8);
    }

    private void link() {
        campaignStats.update(gm, sessionId, Dtos.updateCampaignStats(board(snapshots, gm, sessionId).stats(), null,
                List.of(), List.of(monsters)), owner);
    }

    private static TravelEncounter anywhere(int percent, UUID projectId, String table) {
        return new TravelEncounter(null, null, percent, projectId, table);
    }

    private void encounters(TravelEncounter... encounters) {
        travelMaps.setRules(gm, sessionId, travelId, new TravelRules(0, null, List.of(encounters)));
    }

    private void badEncounters(String why, TravelEncounter... encounters) {
        refused(() -> encounters(encounters), HttpStatus.BAD_REQUEST, why);
    }

    private List<EncounterDto> roll(Integer... hexes) {
        return controller.encounters(sessionId, travelId, new TravelCommand(List.of(hexes), TravelWay.FOOT, null), as(gm),
                new MockHttpServletRequest());
    }

    private GeneratorUser as(ParticipantPrincipal actor) {
        return new GeneratorUser(actor, owner);
    }

    private TravelDto land(ParticipantPrincipal viewer) {
        return board(snapshots, viewer, sessionId).maps().getLast().travel();
    }

    private List<RollDto> log(ParticipantPrincipal viewer) {
        return dice.visibleTo(viewer, sessionId, false);
    }
}
