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
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
class TokenEditTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardService board;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID npcToken;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Edit campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = sessions.snapshot(gm, sessionId).maps().get(0).id();
        player = joinAs(gmInfo.joinCode(), "Alice");
        // A revealed first map with fog off: the player can see the NPC, so only the description hiding is tested.
        npcToken = board.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Goblin", "Guards the gate", 50, 50, "#00ff00", null, null))
                .token().id();
    }

    private TokenDto tokenOf(ParticipantPrincipal who) {
        return sessions.snapshot(who, sessionId).maps().stream()
                .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow()
                .tokens().stream().filter(t -> t.id().equals(npcToken)).findFirst().orElseThrow();
    }

    private ParticipantPrincipal joinAs(String joinCode, String name) {
        SessionInfo info = sessions.join(new JoinSessionRequest(joinCode, name, null)).info();
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    @Test
    void theGmSeesTheDescriptionButPlayersNeverDo() {
        assertThat(tokenOf(gm).description()).isEqualTo("Guards the gate");
        assertThat(tokenOf(player).description()).isNull();
    }

    @Test
    void theGmRenamesAndDescribesAndPicturesAToken() {
        var updated = board.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Orc", "Angry now", null)).token();
        assertThat(updated.label()).isEqualTo("Orc");
        assertThat(updated.description()).isEqualTo("Angry now");
        assertThat(tokenOf(gm).label()).isEqualTo("Orc");
        assertThat(tokenOf(gm).description()).isEqualTo("Angry now");
    }

    @Test
    void aBlankNameIsRejected() {
        assertThatThrownBy(() -> board.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "   ", "x", null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void anUnknownPictureIsRejected() {
        assertThatThrownBy(() -> board.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Orc", "", UUID.randomUUID())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void playersCannotEditTokens() {
        assertThatThrownBy(() -> board.updateToken(player, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Hacked", "", null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void theDescriptionIsCappedAtTwoThousandCharacters() {
        var updated = board.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Orc", "x".repeat(5000), null)).token();
        assertThat(updated.description()).hasSize(2000);
    }
}
