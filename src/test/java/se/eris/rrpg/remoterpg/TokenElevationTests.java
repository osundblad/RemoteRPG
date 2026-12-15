package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenElevationCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * How high a PC or NPC is above the ground, in whole squares: 0 (on the ground) until raised, below the ground when
 * negative. The GM raises any token, a player those they may move; everybody who sees the token sees how high it is.
 * It stays where it is when the token moves, and a copy on another map starts on the ground.
 */
@ApplicationTest
class TokenElevationTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    MapService maps;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Elevation", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
    }

    @Test
    void aTokenIsOnTheGroundUntilRaised_andMayGoBelowIt() {
        TokenDto harpy = addNpc("Harpy", true);
        assertThat(harpy.elevation()).isZero();

        BoardEvent raised = elevate(gm, harpy, 6);
        assertThat(raised.type()).isEqualTo(EventType.TOKEN_UPDATED);
        assertThat(raised.token().elevation()).isEqualTo(6);
        assertThat(tokenOf(harpy.id()).elevation()).isEqualTo(6);

        elevate(gm, harpy, -2);
        assertThat(tokenOf(harpy.id()).elevation()).isEqualTo(-2);
    }

    @Test
    void thePlayersSeeHowHighAShownTokenIs() {
        TokenDto harpy = addNpc("Harpy", true);

        BoardEvent raised = elevate(gm, harpy, 4);

        assertThat(filter.forPlayers(raised).token().elevation()).isEqualTo(4);
    }

    @Test
    void thePlayerRaisesTheirOwnPc_butNotAnNpc() {
        TokenDto hero = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Hero", null,
                100, 100, "#ff0000", player.participantId(), null, null, null)).token();
        TokenDto harpy = addNpc("Harpy", true);

        assertThat(elevate(player, hero, 3).token().elevation()).isEqualTo(3);
        refused(() -> elevate(player, harpy, 3), HttpStatus.FORBIDDEN, "You may not move this token");
        assertThat(tokenOf(harpy.id()).elevation()).isZero();
    }

    @ParameterizedTest
    @ValueSource(ints = {1000, -1000})
    void refusesMoreThan999SquaresAboveOrBelowTheGround(int squares) {
        TokenDto harpy = addNpc("Harpy", true);

        refused(() -> elevate(gm, harpy, squares), HttpStatus.BAD_REQUEST,
                "Above the ground must be between -999 and 999 squares");
        assertThat(elevate(gm, harpy, 999).token().elevation()).isEqualTo(999);
        assertThat(elevate(gm, harpy, -999).token().elevation()).isEqualTo(-999);
    }

    @Test
    void itStaysAsHighWhenTheTokenMoves() {
        TokenDto harpy = addNpc("Harpy", true);
        elevate(gm, harpy, 5);

        tokenCommands.moveToken(gm, sessionId, mapId, Dtos.moveToken(harpy.id(), 300, 100, true));

        assertThat(tokenOf(harpy.id())).extracting(TokenDto::x, TokenDto::elevation).containsExactly(300.0, 5);
    }

    @Test
    void aCopyOnAnotherMapStartsOnTheGround() {
        TokenDto harpy = addNpc("Harpy", true);
        elevate(gm, harpy, 5);
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();

        List<BoardEvent> copies = tokenCommands.copyTokens(gm, sessionId, cellar,
                Dtos.copyTokens(List.of(harpy.id()), 200, 200));

        assertThat(copies).extracting(e -> e.token().elevation()).containsExactly(0);
    }

    private TokenDto addNpc(String label, boolean revealed) {
        TokenDto npc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, label, null,
                300, 300, "#777777", null, null, null, null)).token();
        if (revealed) {
            tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(npc.id(), true));
        }
        return npc;
    }

    private BoardEvent elevate(ParticipantPrincipal who, TokenDto token, int squares) {
        return tokenCommands.setElevation(who, sessionId, mapId, new SetTokenElevationCommand(token.id(), squares));
    }

    private TokenDto tokenOf(UUID tokenId) {
        return board(snapshots, gm, sessionId).maps().stream()
                .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow()
                .tokens().stream().filter(t -> t.id().equals(tokenId)).findFirst().orElseThrow();
    }
}
