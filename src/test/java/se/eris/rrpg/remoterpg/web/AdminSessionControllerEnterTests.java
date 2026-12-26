package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionNameDto;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignDeletion;
import se.eris.rrpg.remoterpg.service.CampaignTrash;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignPictures;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.VttCampaigns;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.security.Principal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Switching to a campaign from the All campaigns page (see the HTTP tests for the rest): the game master login made
 * keeps, for the caller's own place, the sign-in as it let the request in, not the count as it is when the login is
 * kept; for another's place (a superadmin's switch), the place as it is now. Anyone else is refused another's place,
 * which they are given only when the campaign changed owner after they were let in. And an admin renaming a campaign
 * there: everybody in it is told.
 */
class AdminSessionControllerEnterTests {

    private final SessionService sessions = mock(SessionService.class);
    private final UserAccess users = mock(UserAccess.class);
    private final SessionLogin logins = mock(SessionLogin.class);
    private final BoardEventPublisher publisher = mock(BoardEventPublisher.class);
    private final Authorization authorization = mock(Authorization.class);
    private final AdminSessionController controller = new AdminSessionController(sessions,
            mock(CampaignMembers.class), mock(ImageService.class), mock(CampaignPictures.class),
            mock(ArchiveService.class), mock(VttCampaigns.class), mock(ImageResponses.class), authorization,
            users, mock(Users.class), logins, publisher, mock(ParticipantSockets.class),
            mock(ExportDownloads.class), mock(CampaignDeletion.class), mock(CampaignTrash.class));
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final UUID sessionId = UUID.randomUUID();
    private final SessionInfo gm = new SessionInfo(sessionId, "Campaign", "CODE", UUID.randomUUID(), "GM", Role.GM,
            "key", true, false, null, null, false, false, false, false, false, false, false);
    private final Principal principal = () -> "someone";

    AdminSessionControllerEnterTests() {
        when(sessions.exists(sessionId)).thenReturn(true);
        when(sessions.gameMasterToEnter(eq(sessionId), anyBoolean(), any(), any()))
                .thenReturn(new SessionService.OwnerChange(gm, List.of(), null));
        when(publisher.to(sessionId)).thenReturn(_ -> {
        });
    }

    /**
     * The place of the request's own login (a game master in a campaign nobody owns, coming in as themselves) is kept
     * with what that login was kept with, not the place as it is now (a user may have taken it over meanwhile).
     */
    @Test
    void theRequestsOwnLoginsPlaceIsKeptWithWhatThatLoginWasKeptWith() {
        ParticipantPrincipal own = new ParticipantPrincipal(gm.participantId(), sessionId, Role.GM);
        when(logins.all(request)).thenReturn(List.of(own));
        when(logins.keptWith(request, gm.participantId())).thenReturn(Optional.of(UserAccess.KeptWith.GUEST));
        when(users.keptWithFor(gm.participantId())).thenReturn(new UserAccess.KeptWith(UUID.randomUUID(), 0));

        controller.enter(sessionId, principal, Optional.of(own), request);

        verify(logins).login(new ParticipantPrincipal(gm.participantId(), sessionId, Role.GM), request,
                UserAccess.KeptWith.GUEST);
    }

    @Test
    void theCallersOwnPlaceIsKeptWithTheSignInAsItLetTheRequestIn() {
        UUID me = signedIn(2);
        // Blocked and let back in while the request ran: the place's user counts 3 now
        when(users.keptWithFor(gm.participantId())).thenReturn(new UserAccess.KeptWith(me, 3));

        controller.enter(sessionId, principal, Optional.empty(), request);

        verify(logins).login(new ParticipantPrincipal(gm.participantId(), sessionId, Role.GM), request,
                new UserAccess.KeptWith(me, 2));
    }

    @Test
    void anotherUsersPlaceIsKeptAsItIsNowForASuperadmin() {
        signedIn(0);
        when(authorization.superadmin(principal)).thenReturn(true);
        UserAccess.KeptWith theirs = new UserAccess.KeptWith(UUID.randomUUID(), 1);
        when(users.keptWithFor(gm.participantId())).thenReturn(theirs);

        controller.enter(sessionId, principal, Optional.empty(), request);

        // Marked as a visit: what is that person's own to do stays theirs
        verify(logins).login(new ParticipantPrincipal(gm.participantId(), sessionId, Role.GM, false, true), request,
                theirs);
    }

    /** A superadmin who is a guest game master there already comes in as themselves, not on a visit. */
    @Test
    void aPlaceTheBrowserIsLoggedInToAsItsOwnIsNoVisit() {
        signedIn(0);
        when(authorization.superadmin(principal)).thenReturn(true);
        when(users.keptWithFor(gm.participantId())).thenReturn(UserAccess.KeptWith.GUEST);
        ParticipantPrincipal own = new ParticipantPrincipal(gm.participantId(), sessionId, Role.GM);
        when(logins.all(request)).thenReturn(List.of(own));

        controller.enter(sessionId, principal, Optional.empty(), request);

        verify(logins).login(own, request, UserAccess.KeptWith.GUEST);
    }

    /**
     * Anyone else is let in as the campaign's owner, or as a game master of a campaign nobody owns, and comes in as
     * their own place; a place of somebody else's, picked in the campaign's turn after the owner changed, is refused
     * and no login of it made.
     */
    @Test
    void anotherUsersPlaceIsRefusedToAnyoneButASuperadmin() {
        signedIn(0);
        ParticipantPrincipal own = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        when(users.keptWithFor(gm.participantId())).thenReturn(new UserAccess.KeptWith(UUID.randomUUID(), 1));

        assertThatThrownBy(() -> controller.enter(sessionId, principal, Optional.of(own), request))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        refused -> assertThat(refused.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        verify(logins, never()).login(any(), any(), any());
    }

    @Test
    void aCampaignAnAdminRenamedIsToldEverybodyInIt() {
        BoardEvent renamed = BoardEvent.sessionRenamed("Dark Woods");
        when(sessions.rename(sessionId, " Dark Woods")).thenReturn(renamed);

        assertThat(controller.rename(sessionId, new SessionNameDto(" Dark Woods"), principal))
                .isEqualTo(new SessionNameDto("Dark Woods"));

        verify(authorization).requireServerAdmin(principal);
        verify(publisher).publish(sessionId, renamed);
    }

    /** The request signed in as a user who had been blocked {@code timesBlocked} times when they signed in. */
    private UUID signedIn(int timesBlocked) {
        UUID id = UUID.randomUUID();
        AppUser user = mock(AppUser.class);
        when(user.getId()).thenReturn(id);
        when(user.getTimesBlocked()).thenReturn(timesBlocked);
        when(users.currentUserId(request)).thenReturn(Optional.of(id));
        when(users.currentUser(request)).thenReturn(Optional.of(user));
        when(users.keptWithSignIn(request)).thenReturn(Optional.of(new UserAccess.KeptWith(id, timesBlocked)));
        return id;
    }
}
