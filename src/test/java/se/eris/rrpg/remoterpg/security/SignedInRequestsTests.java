package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

/** Which requests under way a sign-out reaches. */
class SignedInRequestsTests {

    /** The time in nanoseconds, as {@code System.nanoTime} gives it: any start, even a negative one. */
    private long now = -5_000_000_000L;
    private final SignedInRequests requests = new SignedInRequests(() -> now);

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
        now += Duration.ofSeconds(30).toNanos();
        MockHttpServletRequest late = new MockHttpServletRequest();

        requests.started(late, "s1");

        assertThat(requests.stillSignedIn(late)).isFalse();
    }

    /** An ended session is forgotten after a while; what started then is not marked (a session id is never reused). */
    @Test
    void anEndedSessionIsForgottenAfterAWhile() {
        requests.ended("s1");
        now += SignedInRequests.REMEMBERED.plusSeconds(1).toNanos();
        requests.ended("s2"); // forgets what is older
        MockHttpServletRequest later = new MockHttpServletRequest();

        requests.started(later, "s1");

        assertThat(requests.stillSignedIn(later)).isTrue();
    }

    /** However many sign-outs there are, only those of the last {@code REMEMBERED} are kept. */
    @Test
    void onlyTheSessionsEndedLatelyAreKept() {
        for (int i = 0; i < 1000; i++) {
            requests.ended("old" + i);
        }
        now += Duration.ofSeconds(20).toNanos();
        requests.ended("newer");
        assertThat(requests.sessionsRemembered()).isEqualTo(1001);

        now += SignedInRequests.REMEMBERED.minusSeconds(10).toNanos();
        requests.ended("newest");

        assertThat(requests.sessionsRemembered()).isEqualTo(2);
    }

    /** A session ended twice is remembered from the second time: forgetting the first leaves it. */
    @Test
    void aSessionEndedTwiceIsRememberedFromTheSecondTime() {
        requests.ended("s1");
        now += Duration.ofSeconds(90).toNanos();
        requests.ended("s1");
        now += Duration.ofSeconds(60).toNanos();
        requests.ended("s2"); // forgets the first end of s1
        MockHttpServletRequest late = new MockHttpServletRequest();

        requests.started(late, "s1");

        assertThat(requests.stillSignedIn(late)).isFalse();
    }

    @Test
    void aRequestHandledLeavesNothingUnderWay() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        SignedInRequests.Mark mark = requests.started(request, "s1");

        requests.finished("s1", mark);

        assertThat(requests.sessionsUnderWay()).isZero();
    }
}
