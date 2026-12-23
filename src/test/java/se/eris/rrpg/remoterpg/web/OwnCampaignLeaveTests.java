package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignDeletion;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignTrash;
import se.eris.rrpg.remoterpg.service.Memberships;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** Whose connections are closed when somebody leaves a campaign: theirs once they have left, not when refused. */
class OwnCampaignLeaveTests {

    private final SessionLogin login = mock(SessionLogin.class);
    private final Memberships memberships = mock(Memberships.class);
    private final CampaignMembers members = mock(CampaignMembers.class);
    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final OwnCampaignController controller = new OwnCampaignController(login, mock(UserAccess.class),
            memberships, mock(CampaignDeletion.class), mock(ArchiveService.class), mock(ExportDownloads.class), sockets,
            mock(CampaignTrash.class), members, mock(BoardEventPublisher.class));
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final UUID place = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        when(memberships.of(any(), any(), any())).thenReturn(mock(Memberships.Member.class));
    }

    @Test
    void whoLeftIsCutOffAndLoggedOut() {
        controller.leave(place, request);

        verify(sockets).close(place, ParticipantSockets.LEFT);
        verify(login).logout(place, request);
    }

    @Test
    void anOwnerWhoIsRefusedStaysOnTheirBoard() {
        doThrow(new ResponseStatusException(HttpStatus.BAD_REQUEST)).when(members).leave(any(), any());

        assertThatThrownBy(() -> controller.leave(place, request)).isInstanceOf(ResponseStatusException.class);

        verifyNoInteractions(sockets);
    }

    @Test
    void whoLeftIsCutOffAlsoWhenAnnouncingItFailed() {
        doThrow(new IllegalStateException("broker")).when(members).leave(any(), any());

        assertThatThrownBy(() -> controller.leave(place, request)).isInstanceOf(IllegalStateException.class);

        verify(sockets).close(place, ParticipantSockets.LEFT);
    }
}
