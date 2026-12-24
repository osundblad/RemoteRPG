package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.SignInSessions;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.AccountDeletion;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * What a block does besides saving it (the rest is in {@code BlockingHttpTests}): the user is cut off everywhere, also
 * when the database stops answering once the block is saved.
 */
class AdminUserControllerTests {

    private final Users users = mock(Users.class);
    private final CampaignMembers members = mock(CampaignMembers.class);
    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final SignInSessions signIns = mock(SignInSessions.class);
    private final AdminUserController controller = new AdminUserController(users, mock(UserAccess.class), members,
            sockets, mock(BoardEventPublisher.class), mock(Authorization.class), mock(AccountDeletion.class), signIns);

    private final Authentication admin = new TestingAuthenticationToken("admin", null);
    private final UUID user = UUID.randomUUID();
    private final List<UserIdentity> ways = List.of(new UserIdentity(user, SignInProvider.DISCORD, "1"));

    private void change(UserStatus status) {
        UpdateUserRequest body = mock(UpdateUserRequest.class);
        when(body.status()).thenReturn(status);
        when(users.identitiesOf(user)).thenReturn(ways);
        controller.update(user, body, admin, new MockHttpServletRequest());
    }

    @Test
    void aBlockClosesTheirConnections_thenThoseOfTheirPlaces_andEndsTheirSignIns() {
        UUID place = UUID.randomUUID();
        when(members.participantIdsOf(user)).thenReturn(List.of(place));

        change(UserStatus.BLOCKED);

        InOrder order = inOrder(users, sockets, signIns);
        order.verify(users).update(any(), any(), any());
        order.verify(sockets).closeUser(user);
        order.verify(sockets).close(place);
        order.verify(signIns).endAll(ways);
    }

    @Test
    void aBlockCutsThemOffAlsoWhenTheDatabaseStopsAnsweringOnceItIsSaved() {
        when(members.participantIdsOf(user)).thenThrow(new DataAccessResourceFailureException("no connection"));

        assertThatThrownBy(() -> change(UserStatus.BLOCKED)).isInstanceOf(DataAccessResourceFailureException.class);

        verify(sockets).closeUser(user);
        verify(signIns).endAll(ways);
    }

    @Test
    void theirSignInsEndAlsoWhenTheirConnectionsCannotBeClosed() {
        doThrow(new IllegalStateException("not closed")).when(sockets).closeUser(user);

        assertThatThrownBy(() -> change(UserStatus.BLOCKED)).hasMessage("not closed");

        verify(signIns).endAll(ways);
    }

    @Test
    void aBlockThatIsRefusedCutsNobodyOff() {
        when(users.update(any(), any(), any())).thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN));

        assertThatThrownBy(() -> change(UserStatus.BLOCKED)).isInstanceOf(ResponseStatusException.class);

        verifyNoInteractions(sockets, signIns);
    }

    @Test
    void approvingCutsNobodyOff() {
        change(UserStatus.APPROVED);

        verifyNoInteractions(sockets, signIns);
    }
}
