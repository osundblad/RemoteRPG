package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignPicture;
import se.eris.rrpg.remoterpg.service.CampaignTrash;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * The campaign logins a browser is given by entering, making or joining a campaign (see EnterCampaignHttpTests and
 * BlockingHttpTests for the rest): each keeps whose place it is and how many times that user had been blocked when what
 * let the request in was made, its login of the place or its sign-in, not the count as it is when the login is kept;
 * no database test can hold a request between the two.
 */
class SessionControllerLoginTests {

    private final SessionLogin login = mock(SessionLogin.class);
    private final CampaignMembers members = mock(CampaignMembers.class);
    private final UserAccess users = mock(UserAccess.class);
    private final SessionService sessions = mock(SessionService.class);
    private final JoinThrottle joinThrottle = mock(JoinThrottle.class);
    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final SessionController controller = new SessionController(sessions, members, login,
            mock(BoardEventPublisher.class), joinThrottle, users, mock(Users.class), sockets,
            mock(CampaignPicture.class), mock(ImageResponses.class), mock(CampaignTrash.class));
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final ParticipantPrincipal place = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(),
            Role.GM);

    @ParameterizedTest(name = "as a player {0}")
    @ValueSource(booleans = {false, true})
    void aPlaceTheBrowserIsLoggedInToIsEnteredWithTheCountOfThatLogin(boolean asPlayer) {
        when(login.all(request)).thenReturn(List.of(place));
        UserAccess.KeptWith made = new UserAccess.KeptWith(null, 3); // as a guest's place
        when(login.keptWith(request, place.participantId())).thenReturn(Optional.of(made));
        signedIn(5); // signed in as somebody too: the login lets the request in

        controller.enter(place.participantId(), asPlayer, request);

        verify(login).login(entered(asPlayer), request, made);
    }

    @ParameterizedTest(name = "as a player {0}")
    @ValueSource(booleans = {false, true})
    void aPlaceOfTheSignedInUserIsEnteredWithTheCountOfTheSignIn(boolean asPlayer) {
        when(login.all(request)).thenReturn(List.of());
        UUID me = signedIn(2);
        when(members.ownParticipant(me, place.participantId())).thenReturn(place);

        controller.enter(place.participantId(), asPlayer, request);

        verify(login).login(entered(asPlayer), request, new UserAccess.KeptWith(me, 2));
    }

    /**
     * A campaign made or joined is logged in to as the place of the user the request signed in as (the place is
     * theirs), with the count that sign-in was let in with; as a guest's place when it signed in as nobody.
     */
    @ParameterizedTest(name = "signed in {0}")
    @ValueSource(booleans = {false, true})
    void aCampaignMadeOrJoinedIsLoggedInToAsThePlaceOfTheSignIn(boolean signedIn) {
        UserAccess.KeptWith expected = UserAccess.KeptWith.GUEST;
        if (signedIn) {
            expected = new UserAccess.KeptWith(signedIn(4), 4);
        }
        SessionInfo made = info(Role.GM);
        when(sessions.create(any(), any())).thenReturn(made);
        SessionInfo joined = info(Role.PLAYER);
        joins(new CampaignMembers.JoinResult(joined, null, false));

        controller.create(new CreateSessionRequest("Campaign", "GM"), request);
        controller.join(new JoinSessionRequest("CODE", "Pat", null), request);

        verify(login).login(new ParticipantPrincipal(made.participantId(), made.sessionId(), Role.GM), request,
                expected);
        verify(login).login(new ParticipantPrincipal(joined.participantId(), joined.sessionId(), Role.PLAYER), request,
                expected);
        verify(sockets, never()).close(any(), any());
    }

    /** A join that takes over a guest's place closes the place's connections, made as the guest's. */
    @Test
    void aJoinThatTakesOverAGuestsPlaceClosesItsConnections() {
        signedIn(0);
        SessionInfo joined = info(Role.PLAYER);
        joins(new CampaignMembers.JoinResult(joined, null, true));

        controller.join(new JoinSessionRequest("CODE", "Pat", "key"), request);

        verify(sockets).close(joined.participantId(), ParticipantSockets.ROLE_CHANGED);
    }

    /** Also when the browser cannot be logged in then: a guest's old connections do not go on hearing the place. */
    @Test
    void aTakenOverPlacesConnectionsCloseAlsoWhenTheLoginFails() {
        signedIn(0);
        SessionInfo joined = info(Role.PLAYER);
        joins(new CampaignMembers.JoinResult(joined, null, true));
        doThrow(new IllegalStateException("The database is away")).when(login).login(any(), eq(request), any());

        assertThatThrownBy(() -> controller.join(new JoinSessionRequest("CODE", "Pat", "key"), request))
                .isInstanceOf(IllegalStateException.class);

        verify(sockets).close(joined.participantId(), ParticipantSockets.ROLE_CHANGED);
    }

    /** Joins as the join throttle lets them through, answered with {@code result}. */
    private void joins(CampaignMembers.JoinResult result) {
        when(joinThrottle.guard(eq(request), any())).thenAnswer(call -> call.<Supplier<?>>getArgument(1).get());
        when(members.join(any(), any(), any())).thenReturn(result);
    }

    private static SessionInfo info(Role role) {
        return new SessionInfo(UUID.randomUUID(), "Campaign", "CODE", UUID.randomUUID(), "Pat", role, "key", false,
                false, null, null, false, false, false, false, false, false, false);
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

    private ParticipantPrincipal entered(boolean asPlayer) {
        return new ParticipantPrincipal(place.participantId(), place.sessionId(), place.role(), asPlayer);
    }

    /** A sign-in at the same moment took the login along: the browser is not told it is logged out. */
    @Test
    void aLogoutThatASignInOvertookIsRefused() {
        when(login.logout(request)).thenReturn(true, false);

        controller.logout(request);

        refused(() -> controller.logout(request), HttpStatus.CONFLICT, "Log out again");
    }
}
