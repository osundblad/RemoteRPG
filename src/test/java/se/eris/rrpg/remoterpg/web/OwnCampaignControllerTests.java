package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignDeletion;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignTrash;
import se.eris.rrpg.remoterpg.service.Memberships;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Changing a campaign from the home page: each change is made in the campaign's turn, once the request is found to count
 * still, and whose connections are closed when somebody leaves: theirs once they have left, not when refused.
 */
class OwnCampaignControllerTests {

    private final SessionLogin login = mock(SessionLogin.class);
    private final Memberships memberships = mock(Memberships.class);
    private final CampaignMembers members = mock(CampaignMembers.class);
    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final CampaignDeletion deletion = mock(CampaignDeletion.class);
    private final CampaignTrash trash = mock(CampaignTrash.class);
    private final CampaignOrder order = new CampaignOrder();
    private final LetIn letIn = mock(LetIn.class);
    private final ArchiveService archives = mock(ArchiveService.class);
    private final ExportDownloads exports = mock(ExportDownloads.class);
    private final OwnCampaignController controller = new OwnCampaignController(login, mock(UserAccess.class),
            memberships, deletion, archives, exports, sockets,
            trash, members, mock(BoardEventPublisher.class), new LeaveThrottle(1), order, letIn,
            mock(SessionService.class));
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final UUID place = UUID.randomUUID();
    private final UUID campaign = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        Memberships.Member member = new Memberships.Member(place, campaign, Role.PLAYER, null, "Pat");
        when(memberships.of(any(), any(), any())).thenReturn(member);
        when(memberships.inTrash(any(), any(), any())).thenReturn(member);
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

    /** Joining and leaving in a row would tell the GMs of new names without end. */
    @Test
    void aCampaignManyHaveLeftLatelyIsNotLeft() {
        controller.leave(place, request);

        assertThatThrownBy(() -> controller.leave(place, request)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Many have left");

        verify(members, times(1)).leave(any(), any());
    }

    /** Twenty guests with the invitation code joining and leaving do not keep the members in. */
    @Test
    void aMemberOfTwoHoursLeavesWhenManyWhoHadJustJoinedHaveLeft() {
        controller.leave(place, request);
        UUID old = UUID.randomUUID();
        when(memberships.of(any(), any(), any())).thenReturn(new Memberships.Member(old, campaign, Role.PLAYER, null,
                "Old", true, false, Instant.now().minus(Duration.ofHours(2))));

        controller.leave(old, request);

        verify(sockets).close(old, ParticipantSockets.LEFT);
        when(memberships.of(any(), any(), any())).thenReturn(new Memberships.Member(place, campaign, Role.PLAYER, null,
                "New", true, false, Instant.now()));
        assertThatThrownBy(() -> controller.leave(place, request)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Many have left");
    }

    /** The browser may be let in with another of its campaigns, so this one's own logout is asked for. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void aDownloadStopsOnceItsCampaignIsLoggedOut(boolean trashed) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        when(archives.exportName(campaign)).thenReturn("Dragons");
        when(trash.requireMayDownload(any())).thenReturn("Dragons");
        if (trashed) {
            controller.exportFromTrash(place, request, response);
        } else {
            controller.export(place, request, response);
        }
        ArgumentCaptor<Runnable> stillMay = ArgumentCaptor.forClass(Runnable.class);
        verify(exports).send(any(), any(), any(), any(), stillMay.capture());
        stillMay.getValue().run();

        doThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED)).when(letIn).require(request, place);

        assertThatThrownBy(stillMay.getValue()::run).isInstanceOf(ResponseStatusException.class);
    }

    private Map<String, Runnable> changes() {
        return Map.of("delete", () -> controller.delete(place, request),
                "restore", () -> controller.restore(place, request),
                "deleteForGood", () -> controller.deleteForGood(place, request),
                "archive", () -> controller.archive(place, true, request),
                "leave", () -> controller.leave(place, request));
    }

    /** Its sender was blocked, say, while it waited for the campaign's turn. */
    @ParameterizedTest
    @ValueSource(strings = {"delete", "restore", "deleteForGood", "archive", "leave"})
    void aRequestThatNoLongerCountsOnceItHasTheTurnChangesNothing(String change) {
        doAnswer(_ -> {
            assertThat(CompletableFuture.supplyAsync(() -> order.tryLock(campaign)).join())
                    .as("the turn is free to others").isFalse();
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }).when(letIn).require(request, place);

        assertThatThrownBy(changes().get(change)::run).isInstanceOf(ResponseStatusException.class);

        verifyNoInteractions(deletion, trash, members, sockets);
        assertThat(order.remembered()).as("turns still taken").isZero();
    }
}
