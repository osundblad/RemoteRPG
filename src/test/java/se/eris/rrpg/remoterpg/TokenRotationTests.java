package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Tokens are turned like objects: by whoever may move them, kept when only moved, and normalized to 0..360. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class TokenRotationTests {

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

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Turning", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
    }

    @Test
    void aNewAddedToken_facesUp() {
        UUID tokenId = addToken(TokenType.NPC, null);

        // When / Then
        assertThat(tokenOf(gm, tokenId).rotation()).isZero();
    }

    @Test
    void moveToken_gameMasterTurnsAToken_everybodySeesIt() {
        UUID id = addToken(TokenType.PC, player.participantId());

        // When
        BoardEvent event = tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(id, 100, 100, 90.0, true));

        // Then
        assertThat(event.token().rotation()).isEqualTo(90);
        assertThat(tokenOf(gm, id).rotation()).isEqualTo(90);
        assertThat(tokenOf(player, id).rotation()).isEqualTo(90);
    }

    @Test
    void moveToken_anglesAreKeptBetween0And360() {
        UUID id = addToken(TokenType.NPC, null);

        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(id, 100, 100, -90.0, true));
        assertThat(tokenOf(gm, id).rotation()).isEqualTo(270);

        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(id, 100, 100, 375.0, true));
        assertThat(tokenOf(gm, id).rotation()).isEqualTo(15);
    }

    @Test
    void moveToken_movingWithoutAnAngleKeepsTheWayTheTokenFaces() {
        UUID id = addToken(TokenType.NPC, null);
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(id, 100, 100, 45.0, true));

        BoardEvent moved = tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(id, 200, 210, true));

        assertThat(moved.token().rotation()).isEqualTo(45);
        TokenDto token = tokenOf(gm, id);
        assertThat(token.x()).isEqualTo(200);
        assertThat(token.rotation()).isEqualTo(45);
    }

    @Test
    void moveToken_aTurnInFlightIsRelayedButNotStored() {
        UUID id = addToken(TokenType.NPC, null);

        BoardEvent event = tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(id, 100, 100, 30.0, false));

        assertThat(event.token().rotation()).isEqualTo(30);
        assertThat(tokenOf(gm, id).rotation()).isZero();
    }

    @Test
    void moveToken_aPlayerTurnsTheirOwnPcButNotOthers() {
        UUID own = addToken(TokenType.PC, player.participantId());
        UUID npc = addToken(TokenType.NPC, null);

        // When / Then
        tokenCommands.moveToken(player, sessionId, mapId, new MoveTokenCommand(own, 100, 100, 180.0, true));
        assertThat(tokenOf(gm, own).rotation()).isEqualTo(180);

        // When / Then
        assertThatThrownBy(() -> tokenCommands.moveToken(player, sessionId, mapId,
                new MoveTokenCommand(npc, 100, 100, 180.0, true)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
        assertThat(tokenOf(gm, npc).rotation()).isZero();
    }

    @Test
    void moveToken_anAngleThatIsNotANumber_isRejected() {
        UUID id = addToken(TokenType.NPC, null);

        assertThatThrownBy(() -> tokenCommands.moveToken(gm, sessionId, mapId,
                new MoveTokenCommand(id, 100, 100, Double.NaN, true)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("400");
    }

    @Test
    void copyTokens_aCopyOnAnotherMap_facesTheSameWay() {
        UUID id = addToken(TokenType.NPC, null);
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(id, 100, 100, 60.0, true));
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();

        List<BoardEvent> copies = tokenCommands.copyTokens(gm, sessionId, cellar, new CopyTokensCommand(List.of(id), 35, 35));

        assertThat(copies).singleElement().extracting(e -> e.token().rotation()).isEqualTo(60.0);
    }

    private UUID addToken(TokenType type, UUID owner) {
        return tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(type, "Hero", null, 100, 100, "#ff0000",
                owner, null)).token().id();
    }

    private TokenDto tokenOf(ParticipantPrincipal who, UUID tokenId) {
        return snapshots.snapshot(who, sessionId).maps().stream()
                .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow()
                .tokens().stream().filter(t -> t.id().equals(tokenId)).findFirst().orElseThrow();
    }

}
