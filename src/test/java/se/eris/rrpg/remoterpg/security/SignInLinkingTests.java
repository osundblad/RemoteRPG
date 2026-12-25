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

    private SignInLinking at(Instant now) {
        return new SignInLinking(access, Clock.fixed(now, ZoneOffset.UTC));
    }

    @Test
    void theAccountThatAskedGetsTheNextSignIn_once() {
        when(access.currentUserId(request)).thenReturn(Optional.of(user));
        SignInLinking linking = at(NOW);

        assertThat(linking.request(request, null)).isTrue();

        assertThat(linking.target(request)).contains(new Users.AskedFor(user, null));
        assertThat(linking.target(request)).isEmpty();
    }

    @Test
    void withoutAskingASignInJoinsNoAccount() {
        when(access.currentUserId(request)).thenReturn(Optional.of(user));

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
        when(access.currentUserId(request)).thenReturn(Optional.of(user));
        at(NOW).request(request, null);
        when(access.currentUserId(request)).thenReturn(Optional.of(UUID.randomUUID()));

        assertThat(at(NOW).target(request)).isEmpty();
    }

    @Test
    void askingLongAgoNoLongerCounts() {
        when(access.currentUserId(request)).thenReturn(Optional.of(user));
        at(NOW).request(request, null);

        assertThat(at(NOW.plus(SignInLinking.MAX_AGE).plusSeconds(1)).target(request)).isEmpty();
    }

    @Test
    void askingToSignInOnceMoreNamesTheWayToSignIn() {
        when(access.currentUserId(request)).thenReturn(Optional.of(user));
        UUID way = UUID.randomUUID();
        at(NOW).request(request, way);

        assertThat(at(NOW).target(request)).contains(new Users.AskedFor(user, way));
    }

    @Test
    void whatCannotBeReadIsNoAsking() {
        when(access.currentUserId(request)).thenReturn(Optional.of(user));
        request.getSession().setAttribute(SignInLinking.ATTRIBUTE, user + "/nonsense " + NOW.getEpochSecond());

        assertThat(at(NOW).target(request)).isEmpty();
    }
}
