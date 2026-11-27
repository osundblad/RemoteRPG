package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Renaming a campaign: only its GM may, the name is checked as when creating, and everybody gets the new name. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class CampaignRenameTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Old name", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
    }

    private static HttpStatus statusOf(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    @Test
    void theGmRenamesTheCampaignForEverybody() {
        BoardEvent event = sessions.rename(gm, sessionId, "  Drakjakten i Ödemarken  ");

        assertThat(event.type()).isEqualTo(EventType.SESSION_RENAMED);
        assertThat(event.sessionName()).isEqualTo("Drakjakten i Ödemarken");
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(snapshots.snapshot(player, sessionId).sessionName()).isEqualTo("Drakjakten i Ödemarken");
        assertThat(sessions.me(player).sessionName()).isEqualTo("Drakjakten i Ödemarken");
        assertThat(sessions.me(gm).sessionName()).isEqualTo("Drakjakten i Ödemarken");
    }

    @Test
    void aPlayerCannotRenameTheCampaign() {
        assertThatThrownBy(() -> sessions.rename(player, sessionId, "Mine now"))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(statusOf(e)).isEqualTo(HttpStatus.FORBIDDEN));

        assertThat(snapshots.snapshot(gm, sessionId).sessionName()).isEqualTo("Old name");
    }

    @Test
    void theGmOfAnotherCampaignCannotRenameIt() {
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Other GM"));
        ParticipantPrincipal otherGm = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);

        assertThatThrownBy(() -> sessions.rename(otherGm, sessionId, "Taken over"))
                .isInstanceOf(ResponseStatusException.class);

        assertThat(snapshots.snapshot(gm, sessionId).sessionName()).isEqualTo("Old name");
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "   "})
    void aBlankNameIsRefused(String name) {
        assertThatThrownBy(() -> sessions.rename(gm, sessionId, name))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Campaign name must be 1-100 characters")
                .satisfies(e -> assertThat(statusOf(e)).isEqualTo(HttpStatus.BAD_REQUEST));

        assertThat(snapshots.snapshot(gm, sessionId).sessionName()).isEqualTo("Old name");
    }

    @Test
    void aNameOfAtMost100CharactersIsAccepted() {
        assertThat(sessions.rename(gm, sessionId, "x".repeat(100)).sessionName()).hasSize(100);

        assertThatThrownBy(() -> sessions.rename(gm, sessionId, "x".repeat(101)))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("1-100");
    }

    @Test
    void aNewCampaignsNameIsStripped() {
        SessionInfo created = sessions.create(new CreateSessionRequest("  Spaced  ", "GM"));

        assertThat(created.sessionName()).isEqualTo("Spaced");
    }
}
