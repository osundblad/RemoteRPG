package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.SignInWays;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The browser counts as just signed in for ten minutes after its sign-in, which is when its session was made. */
class SignInWaysControllerTests {

    @ParameterizedTest(name = "{0} seconds after signing in: {1}")
    @CsvSource({"0, true", "599, true", "601, false", "40000, false"})
    void signedInJustNowForTenMinutes(long secondsAgo, boolean fresh) {
        SignInWays ways = mock(SignInWays.class);
        UserAccess access = mock(UserAccess.class);
        MockHttpServletRequest browser = new MockHttpServletRequest();
        Instant signedInAt = Instant.ofEpochMilli(browser.getSession(true).getCreationTime());
        AppUser user = new AppUser(null, "Someone", "Someone");
        Users.Account account = new Users.Account(SignInProvider.TELEGRAM, "1", null, false, "Someone");
        when(access.currentSignIn(browser))
                .thenReturn(Optional.of(new UserAccess.SignedIn(account, user, Users.ServerRole.USER)));

        new SignInWaysController(ways, mock(SignInRemoval.class), access, mock(Authorization.class),
                mock(ParticipantSockets.class),
                Clock.fixed(signedInAt.plus(Duration.ofSeconds(secondsAgo)), ZoneOffset.UTC)).own(browser);

        verify(ways).own(eq(user.getId()), eq(new SignInWays.SignedInWith(account, fresh ? signedInAt : null)), any());
    }
}
