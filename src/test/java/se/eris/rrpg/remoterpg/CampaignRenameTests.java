package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Renaming a campaign: only its GM may, the name is checked as when creating, and everybody gets the new name. */
@ApplicationTest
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
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Old name", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        player = made.player();
    }

    @Test
    void theGmRenamesTheCampaignForEverybody() {
        BoardEvent event = sessions.rename(gm, sessionId, "  Drakjakten i Ödemarken  ");

        assertThat(event.type()).isEqualTo(EventType.SESSION_RENAMED);
        assertThat(event.sessionName()).isEqualTo("Drakjakten i Ödemarken");
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(board(snapshots, player, sessionId).sessionName()).isEqualTo("Drakjakten i Ödemarken");
        assertThat(sessions.me(player).sessionName()).isEqualTo("Drakjakten i Ödemarken");
        assertThat(sessions.me(gm).sessionName()).isEqualTo("Drakjakten i Ödemarken");
    }

    @Test
    void aPlayerCannotRenameTheCampaign() {
        refused(() -> sessions.rename(player, sessionId, "Mine now"), HttpStatus.FORBIDDEN, "Only the game master");

        assertThat(board(snapshots, gm, sessionId).sessionName()).isEqualTo("Old name");
    }

    @Test
    void theGmOfAnotherCampaignCannotRenameIt() {
        SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Other GM"), null);
        ParticipantPrincipal otherGm = new ParticipantPrincipal(other.participantId(), other.sessionId(), Role.GM);

        refused(() -> sessions.rename(otherGm, sessionId, "Taken over"), HttpStatus.FORBIDDEN, "Not a participant");

        assertThat(board(snapshots, gm, sessionId).sessionName()).isEqualTo("Old name");
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "   "})
    void aBlankNameIsRefused(String name) {
        refused(() -> sessions.rename(gm, sessionId, name), HttpStatus.BAD_REQUEST,
                "Campaign name must be 1-100 characters");

        assertThat(board(snapshots, gm, sessionId).sessionName()).isEqualTo("Old name");
    }

    @Test
    void aNameOfAtMost100CharactersIsAccepted() {
        assertThat(sessions.rename(gm, sessionId, "x".repeat(100)).sessionName()).hasSize(100);

        refused(() -> sessions.rename(gm, sessionId, "x".repeat(101)), HttpStatus.BAD_REQUEST, "1-100");
    }

    @Test
    void aNewCampaignsNameIsStripped() {
        SessionInfo created = sessions.create(new CreateSessionRequest("  Spaced  ", "GM"), null);

        assertThat(created.sessionName()).isEqualTo("Spaced");
    }
}
