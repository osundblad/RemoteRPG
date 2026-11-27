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
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
class ParticipantRemovalTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID pcToken;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Test campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo joined = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, joined.role());
        pcToken = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 10, 10, "#ff0000", player.participantId(), null))
                .token().id();
    }

    @Test
    void removingAPlayerUnassignsTheirTokensAndDropsThemFromTheGame() {
        List<BoardEvent> events = members.removeParticipant(gm, sessionId, player.participantId());

        // The player's token is now a GM token (no owner), and the removal is announced.
        BoardEvent tokenUpdate = events.stream()
                .filter(e -> e.type() == EventType.TOKEN_UPDATED).findFirst().orElseThrow();
        assertThat(tokenUpdate.token().id()).isEqualTo(pcToken);
        assertThat(tokenUpdate.token().ownerParticipantId()).isNull();
        assertThat(events.getLast().type()).isEqualTo(EventType.PARTICIPANT_REMOVED);
        assertThat(events.getLast().participant().id()).isEqualTo(player.participantId());

        // The participant is gone, but the token stays on the board.
        assertThat(snapshots.snapshot(gm, sessionId).participants())
                .noneMatch(p -> p.id().equals(player.participantId()));
        assertThat(snapshots.snapshot(gm, sessionId).maps().getFirst().tokens())
                .anyMatch(t -> t.id().equals(pcToken) && t.ownerParticipantId() == null);
    }

    @Test
    void onlyTheGmCanRemove_andTheGmCannotBeRemoved() {
        assertThatThrownBy(() -> members.removeParticipant(player, sessionId, gm.participantId()))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> members.removeParticipant(gm, sessionId, gm.participantId()))
                .isInstanceOf(ResponseStatusException.class);
    }
}
