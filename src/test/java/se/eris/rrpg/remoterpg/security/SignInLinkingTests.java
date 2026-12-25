package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import se.eris.rrpg.remoterpg.service.Users;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** A new way to sign in joins the account signed in on the browser only when that user asked, and not long ago. */
class SignInLinkingTests {

    private static final Instant NOW = Instant.parse("2026-11-20T10:00:00Z");
    private final UserAccess access = mock(UserAccess.class);
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final UUID user = UUID.randomUUID();

    private final UUID with = UUID.randomUUID();

    /** The browser is signed in as the user, with the way {@code with}; the user was blocked twice before. */
    private void signedInAs(UUID signedIn) {
        when(access.currentUserId(request)).thenReturn(Optional.of(signedIn));
        when(access.keptWithSignIn(request)).thenReturn(Optional.of(new UserAccess.KeptWith(signedIn, 2, with)));
    }

    private SignInLinking at(Instant now) {
        return new SignInLinking(access, Clock.fixed(now, ZoneOffset.UTC));
    }

    @Test
    void theAccountThatAskedGetsTheNextSignIn_once() {
        signedInAs(user);
        SignInLinking linking = at(NOW);

        assertThat(linking.request(request, null)).isTrue();

        assertThat(linking.target(request)).contains(new Users.AskedFor(user, null, with, 2));
        assertThat(linking.target(request)).isEmpty();
    }

    @Test
    void withoutAskingASignInJoinsNoAccount() {
        signedInAs(user);

        assertThat(at(NOW).target(request)).isEmpty();
    }

    @Test
    void nobodySignedInCannotAsk() {
        when(access.currentUserId(request)).thenReturn(Optional.empty());

        assertThat(at(NOW).request(request, null)).isFalse();
        assertThat(at(NOW).target(request)).isEmpty();
    }

    @Test
    void anotherAccountSignedInMeanwhileGetsNothing() {
        signedInAs(user);
        at(NOW).request(request, null);
        signedInAs(UUID.randomUUID());

        assertThat(at(NOW).target(request)).isEmpty();
    }

    /** The way to sign in the browser is signed in with was removed meanwhile. */
    @Test
    void aBrowserNoLongerSignedInGetsNothing() {
        signedInAs(user);
        at(NOW).request(request, null);
        when(access.keptWithSignIn(request)).thenReturn(Optional.of(new UserAccess.KeptWith(user,
                Users.NEVER_COUNTS)));

        assertThat(at(NOW).target(request)).isEmpty();
    }

    @Test
    void askingLongAgoNoLongerCounts() {
        signedInAs(user);
        at(NOW).request(request, null);

        assertThat(at(NOW.plus(SignInLinking.MAX_AGE).plusSeconds(1)).target(request)).isEmpty();
    }

    @Test
    void askingToSignInOnceMoreNamesTheWayToSignIn() {
        signedInAs(user);
        UUID way = UUID.randomUUID();
        at(NOW).request(request, way);

        assertThat(at(NOW).target(request)).contains(new Users.AskedFor(user, way, with, 2));
    }

    @Test
    void whatCannotBeReadIsNoAsking() {
        signedInAs(user);
        request.getSession().setAttribute(SignInLinking.ATTRIBUTE, user + "/nonsense " + NOW.getEpochSecond());

        assertThat(at(NOW).target(request)).isEmpty();
    }
}
