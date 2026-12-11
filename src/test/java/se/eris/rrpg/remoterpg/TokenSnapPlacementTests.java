package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.MapTokenSnapCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.StoredPositions;
import se.eris.rrpg.remoterpg.service.StoredPositions.Kind;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The GM's token placement, each map's own: tokens go anywhere by default, and on half squares or square centres once
 * the GM says so for the map, however they are put down (added, copied or moved) and by whoever. It limits where a
 * token lands, not its drag: the positions under way are relayed where they are taken, and only the drop snaps. A map
 * without a placement of its own has the campaign's, from before each map had its own.
 */
@ApplicationTest
class TokenSnapPlacementTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    PlayState state;
    @Autowired
    MapService maps;
    @Autowired
    StoredPositions positions;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Snapping", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
    }

    @Test
    void tokensArePutDownFreelyByDefault() {
        assertThat(board(snapshots, player, sessionId).settings().tokenSnap()).isEqualTo(TokenSnap.FREE);
        assertThat(board(snapshots, player, sessionId).maps().getFirst().tokenSnap()).isNull();
        UUID id = addPc(12, 13);

        BoardEvent moved = move(player, id, 101, 52, true);

        assertThat(moved.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(101.0, 52.0);
    }

    @Test
    void onlyTheGmSetsAMapsPlacement_andEverybodySeesItOnThatMapAlone() {
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
        refused(() -> setSnap(player, mapId, TokenSnap.GRID), HttpStatus.FORBIDDEN, "game master");
        refused(() -> maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(null)), HttpStatus.BAD_REQUEST,
                "Token placement is required");
        refused(() -> maps.setTokenSnap(gm, sessionId, mapId, null), HttpStatus.BAD_REQUEST,
                "Token placement is required");

        BoardEvent event = setSnap(gm, mapId, TokenSnap.HALF);

        assertThat(event.map().tokenSnap()).isEqualTo(TokenSnap.HALF);
        var seen = board(snapshots, player, sessionId);
        assertThat(seen.maps()).filteredOn(m -> m.id().equals(mapId)).singleElement()
                .extracting(m -> m.tokenSnap()).isEqualTo(TokenSnap.HALF);
        // The Cellar, still hidden from the players, keeps none of its own.
        assertThat(board(snapshots, gm, sessionId).maps()).filteredOn(m -> m.id().equals(cellar)).singleElement()
                .extracting(m -> m.tokenSnap()).isNull();
        // The campaign's stays as it was.
        assertThat(seen.settings().tokenSnap()).isEqualTo(TokenSnap.FREE);
    }

    @Test
    void eachMapPutsTokensDownByItsOwnPlacement() {
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
        UUID here = addPc(12, 13);
        UUID below = tokenCommands.addToken(gm, sessionId, cellar, Dtos.addToken(TokenType.NPC, "Rat", null, 12, 13,
                "#00ff00", null, null)).token().id();
        setSnap(gm, mapId, TokenSnap.GRID);

        BoardEvent onGrid = move(gm, here, 150, 80, true);
        BoardEvent free = tokenCommands.moveToken(gm, sessionId, cellar, Dtos.moveToken(below, 150, 80, true));

        assertThat(onGrid.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(175.0, 105.0);
        assertThat(free.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(150.0, 80.0);
    }

    @Test
    void aMapWithoutAPlacementOfItsOwnHasTheCampaigns_untilTheGmGivesItOne() {
        // A campaign whose GM chose grid placement before each map had its own.
        state.inNewTransaction(() -> {
            var campaign = campaigns.findById(sessionId).orElseThrow();
            campaign.setRules(campaign.getRules().withTokenSnap(TokenSnap.GRID));
        });
        UUID id = addPc(12, 13);
        assertThat(board(snapshots, player, sessionId).settings().tokenSnap()).isEqualTo(TokenSnap.GRID);
        assertThat(tokenOf(mapId, id)).extracting(TokenDto::x, TokenDto::y).containsExactly(35.0, 35.0);

        setSnap(gm, mapId, TokenSnap.FREE);
        BoardEvent moved = move(player, id, 101, 52, true);

        assertThat(moved.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(101.0, 52.0);
    }

    @Test
    void onTheGridAPlayersDragGlidesAndItsDropLandsInTheMiddleOfTheSquare() {
        UUID id = addPc(12, 13);
        setSnap(gm, mapId, TokenSnap.GRID);

        BoardEvent stepping = move(player, id, 150, 20, false);

        // Under way it goes where it is taken, and nothing is stored: a drag that never ends is put back from there.
        assertThat(stepping.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(150.0, 20.0);
        assertThat(tokenOf(mapId, id)).extracting(TokenDto::x, TokenDto::y).containsExactly(12.0, 13.0);

        BoardEvent dropped = move(player, id, 150, 80, true);

        assertThat(dropped.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(175.0, 105.0);
        assertThat(tokenOf(mapId, id)).extracting(TokenDto::x, TokenDto::y).containsExactly(175.0, 105.0);
    }

    @Test
    void onHalfSquaresAGmDragGlidesAndItsDropLandsOnTheNearestCentreCornerOrEdge() {
        UUID id = addPc(12, 13);
        setSnap(gm, mapId, TokenSnap.HALF);

        BoardEvent stepping = move(gm, id, 50, 101, false);
        BoardEvent dropped = move(gm, id, 50, 100, true);

        assertThat(stepping.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(50.0, 101.0);
        assertThat(dropped.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(35.0, 105.0);
        assertThat(tokenOf(mapId, id)).extracting(TokenDto::x, TokenDto::y).containsExactly(35.0, 105.0);
    }

    @Test
    void aDragNeverDroppedIsPutBackWhereTheTokenLanded_notWhereItWasLastTaken() {
        UUID id = addPc(12, 13);
        setSnap(gm, mapId, TokenSnap.GRID);
        move(player, id, 150, 80, true);

        move(player, id, 301, 22, false); // then the player's connection is lost, mid-drag

        // What the abandoned drag is put right with (AbandonedDrags): the square it landed on, not the spot under way.
        BoardEvent settled = positions.settled(sessionId, mapId, Kind.TOKEN, id);
        assertThat(settled.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(175.0, 105.0);
    }

    @Test
    void addedAndCopiedTokensAreSnappedToo() {
        UUID id = addPc(12, 13);
        setSnap(gm, mapId, TokenSnap.GRID);
        UUID added = addPc(80, 150);
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
        setSnap(gm, cellar, TokenSnap.HALF);

        List<BoardEvent> copies = tokenCommands.copyTokens(gm, sessionId, cellar,
                Dtos.copyTokens(List.of(id), 200, 10));

        assertThat(tokenOf(mapId, added)).extracting(TokenDto::x, TokenDto::y).containsExactly(105.0, 175.0);
        // A copy lands where the map it goes to lets it.
        assertThat(copies).singleElement().extracting(e -> e.token().x(), e -> e.token().y())
                .containsExactly(210.0, 0.0);
        // Snapping applies to where tokens are put from now on; the one already down stays where it was.
        assertThat(tokenOf(mapId, id)).extracting(TokenDto::x, TokenDto::y).containsExactly(12.0, 13.0);
    }

    @Test
    void backToFreeTheTokensGoAnywhereAgain() {
        UUID id = addPc(12, 13);
        setSnap(gm, mapId, TokenSnap.GRID);
        setSnap(gm, mapId, TokenSnap.FREE);

        BoardEvent moved = move(player, id, 101, 52, true);

        assertThat(moved.token()).extracting(TokenDto::x, TokenDto::y).containsExactly(101.0, 52.0);
    }

    private BoardEvent setSnap(ParticipantPrincipal who, UUID map, TokenSnap snap) {
        return maps.setTokenSnap(who, sessionId, map, new MapTokenSnapCommand(snap));
    }

    private UUID addPc(double x, double y) {
        return tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", null, x, y,
                "#ff0000", player.participantId(), null)).token().id();
    }

    private BoardEvent move(ParticipantPrincipal who, UUID id, double x, double y, boolean done) {
        return tokenCommands.moveToken(who, sessionId, mapId, Dtos.moveToken(id, x, y, done));
    }

    private TokenDto tokenOf(UUID map, UUID tokenId) {
        return board(snapshots, gm, sessionId).maps().stream()
                .filter(m -> m.id().equals(map)).findFirst().orElseThrow()
                .tokens().stream().filter(t -> t.id().equals(tokenId)).findFirst().orElseThrow();
    }
}
