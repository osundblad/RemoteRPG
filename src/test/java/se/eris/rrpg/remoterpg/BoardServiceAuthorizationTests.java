package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
class BoardServiceAuthorizationTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardService board;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    ParticipantPrincipal otherPlayer;
    UUID sessionId;
    UUID pcToken;
    UUID npcToken;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Test campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        player = joinAs(gmInfo.joinCode(), "Alice");
        otherPlayer = joinAs(gmInfo.joinCode(), "Bob");

        pcToken = board.addToken(gm, sessionId,
                new AddTokenCommand(TokenType.PC, "Alice", 10, 10, "#ff0000", player.participantId(), null))
                .token().id();
        npcToken = board.addToken(gm, sessionId,
                new AddTokenCommand(TokenType.NPC, "Goblin", 50, 50, "#00ff00", null, null)).token().id();
    }

    private ParticipantPrincipal joinAs(String joinCode, String name) {
        SessionInfo info = sessions.join(new JoinSessionRequest(joinCode, name)).info();
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    @Test
    void playerCanMoveOwnPcToken() {
        BoardEvent event = board.moveToken(player, sessionId, new MoveTokenCommand(pcToken, 20, 30, true));

        assertThat(event.token().x()).isEqualTo(20);
        assertThat(event.token().y()).isEqualTo(30);
        assertThat(sessions.snapshot(player, sessionId).tokens())
                .anySatisfy(t -> {
                    assertThat(t.id()).isEqualTo(pcToken);
                    assertThat(t.x()).isEqualTo(20);
                });
    }

    @Test
    void inFlightMovesAreNotPersisted() {
        board.moveToken(player, sessionId, new MoveTokenCommand(pcToken, 99, 99, false));

        assertThat(sessions.snapshot(player, sessionId).tokens())
                .filteredOn(t -> t.id().equals(pcToken))
                .singleElement()
                .satisfies(t -> assertThat(t.x()).isEqualTo(10));
    }

    @Test
    void playerCannotMoveAnotherPlayersPcToken() {
        assertThatThrownBy(() -> board.moveToken(otherPlayer, sessionId, new MoveTokenCommand(pcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
    }

    @Test
    void playerCannotMoveNpcToken() {
        assertThatThrownBy(() -> board.moveToken(player, sessionId, new MoveTokenCommand(npcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
    }

    @Test
    void gmCanMoveAnyToken() {
        board.moveToken(gm, sessionId, new MoveTokenCommand(npcToken, 5, 5, true));
        board.moveToken(gm, sessionId, new MoveTokenCommand(pcToken, 6, 6, true));
    }

    @Test
    void onlyGmCanDrawAndAddTokens() {
        var stroke = new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0));
        assertThat(board.addStroke(gm, sessionId, stroke).stroke().points()).hasSize(4);

        assertThatThrownBy(() -> board.addStroke(player, sessionId, stroke))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> board.addToken(player, sessionId,
                new AddTokenCommand(TokenType.NPC, "Cheat", 0, 0, "#000000", null, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void participantsCannotTouchOtherSessions() {
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Mallory"));
        var mallory = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);

        assertThatThrownBy(() -> board.moveToken(mallory, sessionId, new MoveTokenCommand(npcToken, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> sessions.snapshot(mallory, sessionId))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void rejectsInvalidInput() {
        assertThatThrownBy(() -> board.moveToken(gm, sessionId, new MoveTokenCommand(npcToken, Double.NaN, 0, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> board.addStroke(gm, sessionId,
                new AddStrokeCommand("red", 3, List.of(0.0, 0.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> board.addStroke(gm, sessionId,
                new AddStrokeCommand("#000000", 3, List.of(0.0, 0.0, 1.0))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void playersDoNotSeeJoinCode() {
        assertThat(sessions.snapshot(gm, sessionId).joinCode()).isNotNull();
        assertThat(sessions.snapshot(player, sessionId).joinCode()).isNull();
    }
}
