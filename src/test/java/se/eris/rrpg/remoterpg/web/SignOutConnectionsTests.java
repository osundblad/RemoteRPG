package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.RemovedSignIns;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.SignInClients;
import se.eris.rrpg.remoterpg.security.SignInLinking;
import se.eris.rrpg.remoterpg.security.SignIns;
import se.eris.rrpg.remoterpg.security.SignedInRequests;
import se.eris.rrpg.remoterpg.security.TelegramLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.AccountDeletion;
import se.eris.rrpg.remoterpg.service.AppBuild;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Signing out, and deleting the account, close the connections of every campaign the browser is logged in to, those a
 * superadmin switched to included, whoever is signed in by then.
 */
class SignOutConnectionsTests {

    private final UserAccess access = mock(UserAccess.class);
    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final SessionLogin logins = new SessionLogin(access, sockets);
    private final MockHttpServletRequest browser = new MockHttpServletRequest();
    private final ParticipantPrincipal own = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(),
            Role.PLAYER);
    private final ParticipantPrincipal visit = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM,
            false, true);

    @BeforeEach
    void setUp() {
        when(access.working(any())).thenAnswer(call -> call.<Map<UUID, UserAccess.KeptWith>>getArgument(0).keySet());
        logins.login(own, browser, UserAccess.KeptWith.GUEST);
        logins.login(visit, browser, UserAccess.KeptWith.GUEST);
    }

    private void everyConnectionIsClosedAndTheSessionEnded() {
        verify(sockets).close(own.participantId(), ParticipantSockets.ROLE_CHANGED);
        verify(sockets).close(visit.participantId(), ParticipantSockets.ROLE_CHANGED);
        assertThat(browser.getSession(false)).isNull();
    }

    @Test
    void signingOutClosesThemAll() {
        new AuthController(new RrpgAuthProperties(true, List.of()), access, mock(SignIns.class), new TelegramLogin(""),
                mock(SignInLinking.class), logins, sockets, mock(SignInClients.class), mock(Users.class),
                mock(AppBuild.class), new SignedInRequests(), new RemovedSignIns()).signOut(browser);

        everyConnectionIsClosedAndTheSessionEnded();
    }

    @Test
    void deletingTheAccountClosesThemAll() {
        AppUser user = new AppUser("someone@example.com", "Someone", "Someone");
        when(access.currentSignIn(browser)).thenReturn(Optional.of(new UserAccess.SignedIn(
                new Users.Account(SignInProvider.DISCORD, "1", null, false, "Someone"), user, Users.ServerRole.USER)));

        new AccountController(access, mock(AccountDeletion.class), logins, mock(BoardEventPublisher.class), sockets)
                .delete(null, browser);

        everyConnectionIsClosedAndTheSessionEnded();
    }
}
