package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

/** Which requests under way a sign-out reaches. */
class SignedInRequestsTests {

    private Instant now = Instant.parse("2026-12-19T18:00:00Z");
    private final SignedInRequests requests = new SignedInRequests(new Clock() {
        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    });

    @Test
    void aSignOutReachesTheRequestsUnderWay_notThoseOfOtherSessions() {
        MockHttpServletRequest mine = new MockHttpServletRequest();
        MockHttpServletRequest other = new MockHttpServletRequest();
        requests.started(mine, "s1");
        requests.started(other, "s2");

        requests.ended("s1");

        assertThat(requests.stillSignedIn(mine)).isFalse();
        assertThat(requests.stillSignedIn(other)).isTrue();
    }

    /** A request that read its session just before the sign-out and comes under way just after is marked as it comes. */
    @Test
    void aRequestThatComesJustAfterItsSessionEndedIsMarked() {
        requests.ended("s1");
        now = now.plusSeconds(30);
        MockHttpServletRequest late = new MockHttpServletRequest();

        requests.started(late, "s1");

        assertThat(requests.stillSignedIn(late)).isFalse();
    }

    /** An ended session is forgotten after a while; what started then is not marked (a session id is never reused). */
    @Test
    void anEndedSessionIsForgottenAfterAWhile() {
        requests.ended("s1");
        now = now.plus(SignedInRequests.REMEMBERED).plusSeconds(1);
        requests.ended("s2"); // forgets what is older
        MockHttpServletRequest later = new MockHttpServletRequest();

        requests.started(later, "s1");

        assertThat(requests.stillSignedIn(later)).isTrue();
    }

    @Test
    void aRequestHandledLeavesNothingUnderWay() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        SignedInRequests.Mark mark = requests.started(request, "s1");

        requests.finished("s1", mark);

        assertThat(requests.sessionsUnderWay()).isZero();
    }
}
