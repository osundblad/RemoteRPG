package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.Cookie;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * Wrong join codes are counted per browser, per address of its own, and for the whole server, whose limit does not hold
 * up a browser someone is known on.
 */
class JoinThrottleTests {

    /** A clock the test moves by hand. */
    private static final class TestClock extends Clock {
        Instant now = Instant.parse("2026-11-17T20:00:00Z");

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    private static final String SHARED = "192.168.65.1";
    private final TestClock clock = new TestClock();
    /** 3 wrong codes per browser and per address, 5 for the whole server; the Docker Desktop gateway is shared. */
    private final JoinThrottle throttle = new JoinThrottle(3, 5, Set.of(SHARED), Duration.ofMinutes(10), clock);

    private static void assertTooMany(ThrowingCallable attempt) {
        assertThatThrownBy(attempt).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void aBrowserIsStoppedAfterTooManyWrongCodes() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt("browser-1", SHARED); // a wrong code: not cleared
        }

        assertTooMany(() -> throttle.attempt("browser-1", SHARED));
    }

    /** Behind Docker Desktop everybody arrives from the gateway: one player's typos must not stop the others. */
    @Test
    void otherBrowsersBehindASharedAddressAreNotStopped() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt("browser-1", SHARED);
        }

        assertThatCode(() -> throttle.attempt("browser-2", SHARED)).doesNotThrowAnyException();
    }

    /** Where the address is a person's own, changing the browser (or its cookie) does not help a guesser. */
    @Test
    void anAddressOfItsOwnIsStoppedWhateverTheBrowser() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt("browser-" + i, "203.0.113.7");
        }

        assertTooMany(() -> throttle.attempt("fresh-browser", "203.0.113.7"));
        assertThatCode(() -> throttle.attempt("fresh-browser", "203.0.113.8")).doesNotThrowAnyException();
    }

    @Test
    void theWholeServerIsStoppedAfterTooManyWrongCodesHoweverTheyAreSpread() {
        for (int i = 0; i < 5; i++) {
            throttle.attempt("browser-" + i, SHARED);
        }

        assertTooMany(() -> throttle.attempt("fresh-browser", "203.0.113.9"));
        assertTooMany(() -> throttle.attempt(null, null));
    }

    @Test
    void refusedAttemptsAreNotCounted() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt("browser-1", SHARED);
        }
        for (int i = 0; i < 10; i++) {
            assertTooMany(() -> throttle.attempt("browser-1", SHARED));
        }

        // only the three wrong codes count towards the whole server's five
        throttle.attempt("browser-2", SHARED);
        throttle.attempt("browser-3", SHARED);
        assertTooMany(() -> throttle.attempt("browser-4", SHARED));
    }

    @Test
    void aBrowserThatSendsNothingToTellItByIsCountedByAddressAndInAll() {
        for (int i = 0; i < 3; i++) {
            throttle.attempt(null, "203.0.113.7");
        }

        assertTooMany(() -> throttle.attempt(null, "203.0.113.7"));
        assertThatCode(() -> throttle.attempt(null, SHARED)).doesNotThrowAnyException();
    }

    @Test
    void wrongCodesOutOfTheWindowNoLongerCount() {
        throttle.attempt("browser-1", SHARED);
        clock.now = clock.now.plus(Duration.ofMinutes(6));
        throttle.attempt("browser-1", SHARED);
        throttle.attempt("browser-1", SHARED);
        assertTooMany(() -> throttle.attempt("browser-1", SHARED));

        clock.now = clock.now.plus(Duration.ofMinutes(5)); // the first is now eleven minutes old
        assertThatCode(() -> throttle.attempt("browser-1", SHARED)).doesNotThrowAnyException();
    }

    @Test
    void rightCodesAreNotCounted() {
        for (int i = 0; i < 10; i++) {
            throttle.attempt("browser-1", "203.0.113.7").cleared();
        }

        assertThatCode(() -> throttle.attempt("browser-1", "203.0.113.7")).doesNotThrowAnyException();
    }

    @Test
    void guessesSentAtOnceGetNoMoreTriesThanOneByOne() throws Exception {
        AtomicInteger passed = new AtomicInteger();
        CountDownLatch go = new CountDownLatch(1);
        try (var threads = Executors.newFixedThreadPool(20)) {
            for (int i = 0; i < 20; i++) {
                int n = i;
                threads.submit(() -> {
                    go.await();
                    try {
                        throttle.attempt("browser-" + n, SHARED); // each a wrong code, from browsers of its own
                        passed.incrementAndGet();
                    } catch (ResponseStatusException tooMany) {
                        // refused
                    }
                    return null;
                });
            }
            go.countDown();
        }

        assertThat(passed).hasValue(5); // the whole server's limit
    }

    @Nested
    class GuardingARequest {

        private static MockHttpServletRequest from(String browser, String address) {
            MockHttpServletRequest request = new MockHttpServletRequest();
            request.setRemoteAddr(address);
            if (browser != null) {
                request.setCookies(new Cookie(JoinThrottle.BROWSER_COOKIE, browser));
            }
            return request;
        }

        private void wrongCode(MockHttpServletRequest request) {
            refused(() -> throttle.guard(request, () -> {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No campaign with that invitation code");
            }), HttpStatus.NOT_FOUND, "No campaign with that invitation code");
        }

        @Test
        void aWrongCodeCountsForTheBrowserInItsCookie() {
            for (int i = 0; i < 3; i++) {
                wrongCode(from("browser-1", SHARED));
            }

            assertTooMany(() -> throttle.guard(from("browser-1", SHARED), () -> "joined"));
            assertThat(throttle.guard(from("browser-2", SHARED), () -> "joined")).isEqualTo("joined");
        }

        @Test
        void aWrongCodeCountsForAnAddressOfItsOwn_withoutACookie() {
            for (int i = 0; i < 3; i++) {
                wrongCode(from(null, "203.0.113.7"));
            }

            assertTooMany(() -> throttle.guard(from("fresh-browser", "203.0.113.7"), () -> "joined"));
        }

        /** A right code, or a request refused for another reason or failing, says nothing about guessing. */
        @Test
        void onlyAWrongCodeCounts() {
            for (int i = 0; i < 10; i++) {
                assertThat(throttle.guard(from("browser-1", SHARED), () -> "joined")).isEqualTo("joined");
                refused(() -> throttle.guard(from("browser-1", SHARED), () -> {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Name is required");
                }), HttpStatus.BAD_REQUEST, "Name is required");
                assertThatThrownBy(() -> throttle.guard(from("browser-1", SHARED), () -> {
                    throw new IllegalStateException("the database is gone");
                })).isInstanceOf(IllegalStateException.class);
            }

            assertThatCode(() -> throttle.guard(from("browser-1", SHARED), () -> "joined"))
                    .doesNotThrowAnyException();
        }

        @Test
        void whatIsAskedIsNotDoneWhileTheBrowserIsStopped() {
            for (int i = 0; i < 3; i++) {
                wrongCode(from("browser-1", SHARED));
            }
            AtomicInteger done = new AtomicInteger();

            assertTooMany(() -> throttle.guard(from("browser-1", SHARED), done::incrementAndGet));
            assertThat(done).hasValue(0);
        }
    }

    @Test
    void theSweepForgetsBrowsersAndAddressesWithNothingRecent() {
        throttle.attempt("browser-1", "203.0.113.7");
        throttle.sweep();
        assertThat(throttle.clients()).isEqualTo(2);

        clock.now = clock.now.plus(Duration.ofMinutes(11));
        throttle.sweep();
        assertThat(throttle.clients()).isZero();
    }

    /**
     * A browser someone is known on by a campaign login (here the header names who) is not held up by the server's
     * limit, and is counted by who it is known as rather than by its cookie.
     */
    @Nested
    class ABrowserSomeoneIsKnownOn {

        /** As the class's throttle, and 6 wrong codes for the known browsers of the whole server. */
        private final JoinThrottle throttle = new JoinThrottle(3, 5, 6, Set.of(SHARED), Duration.ofMinutes(10), clock,
                request -> request.getHeader("Known-As") == null ? List.of() : List.of(request.getHeader("Known-As")));

        private static MockHttpServletRequest from(String browser, String knownAs) {
            MockHttpServletRequest request = new MockHttpServletRequest();
            request.setRemoteAddr(SHARED);
            request.setCookies(new Cookie(JoinThrottle.BROWSER_COOKIE, browser));
            if (knownAs != null) {
                request.addHeader("Known-As", knownAs);
            }
            return request;
        }

        private void wrongCode(MockHttpServletRequest request) {
            assertThatThrownBy(() -> throttle.guard(request, () -> {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No campaign with that invitation code");
            })).isInstanceOfSatisfying(ResponseStatusException.class,
                    e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
        }

        @Test
        void joinsThoughTheServersLimitIsUsedUp() {
            for (int i = 0; i < 5; i++) {
                wrongCode(from("guesser-" + i, null));
            }

            assertTooMany(() -> throttle.guard(from("stranger", null), () -> "joined"));
            assertThat(throttle.guard(from("player", "p:1"), () -> "joined")).isEqualTo("joined");
        }

        @Test
        void isCountedAsWhoItIsKnownAs_whateverItsCookie() {
            for (int i = 0; i < 3; i++) {
                wrongCode(from("cookie-" + i, "p:1"));
            }

            assertTooMany(() -> throttle.guard(from("cookie-new", "p:1"), () -> "joined"));
            assertThat(throttle.guard(from("cookie-new", "p:2"), () -> "joined")).isEqualTo("joined");
        }

        @Test
        void itsWrongCodesCountTowardsTheServersLimitForTheOthers() {
            for (int i = 0; i < 5; i++) {
                wrongCode(from("cookie", "p:" + i));
            }

            assertTooMany(() -> throttle.guard(from("stranger", null), () -> "joined"));
        }

        /**
         * Logins of many campaigns, or many users: the known browsers' wrong codes have a server-wide limit of their
         * own, which holds up every known browser, also a new one.
         */
        @Test
        void knownBrowsersAreStoppedTogetherOnceTheirOwnServerLimitIsUsedUp() {
            for (int i = 0; i < 6; i++) {
                wrongCode(from("cookie-" + i, "p:" + i));
            }

            assertTooMany(() -> throttle.guard(from("cookie-new", "p:new"), () -> "joined"));
            clock.now = clock.now.plus(Duration.ofMinutes(11));
            assertThat(throttle.guard(from("cookie-new", "p:new"), () -> "joined")).isEqualTo("joined");
        }

        /** The others' wrong codes do not count towards the known browsers' limit: they cannot stop those joins. */
        @Test
        void othersWrongCodesLeaveTheKnownBrowsersLimitAlone() {
            for (int i = 0; i < 5; i++) {
                wrongCode(from("guesser-" + i, null));
            }
            for (int i = 0; i < 5; i++) {
                wrongCode(from("cookie-" + i, "p:" + i));
            }

            assertThat(throttle.guard(from("cookie-new", "p:new"), () -> "joined")).isEqualTo("joined");
        }

        @Test
        void isKnownAsItsUserAndTheCampaignOfEachOfItsLogins() {
            UUID user = UUID.randomUUID();
            UUID campaign = UUID.randomUUID();
            ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.GM);
            ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.PLAYER);
            ParticipantPrincipal sameCampaign = new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.PLAYER);

            assertThat(JoinThrottle.knownAs(Optional.of(user), List.of(gm, player, sameCampaign)))
                    .containsExactly("u:" + user, "c:" + campaign, "c:" + player.sessionId());
            assertThat(JoinThrottle.knownAs(Optional.empty(), List.of())).isEmpty();
        }

        /**
         * With one right code anybody can make as many new participants as they like, each a login of its own: they
         * all count as the campaign, so their wrong codes together get no more than one browser's, and the known
         * browsers of other campaigns are not held up by them.
         */
        @Test
        void newParticipantsOfOneCampaignShareItsWrongCodes() {
            UUID campaign = UUID.randomUUID();
            JoinThrottle byLogins = new JoinThrottle(3, 5, 6, Set.of(SHARED), Duration.ofMinutes(10), clock,
                    request -> JoinThrottle.knownAs(Optional.empty(), List.of(new ParticipantPrincipal(
                            UUID.randomUUID(), UUID.fromString(request.getHeader("Known-As")), Role.PLAYER))));
            for (int i = 0; i < 3; i++) {
                MockHttpServletRequest fresh = from("cookie-" + i, campaign.toString());
                assertThatThrownBy(() -> byLogins.guard(fresh, () -> {
                    throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No campaign with that invitation code");
                })).isInstanceOf(ResponseStatusException.class);
            }

            assertTooMany(() -> byLogins.guard(from("cookie-new", campaign.toString()), () -> "joined"));
            assertThat(byLogins.guard(from("cookie-new", UUID.randomUUID().toString()), () -> "joined"))
                    .isEqualTo("joined");
        }
    }

    /**
     * A browser signed in to an account meets no server-wide limit, and fills none: only its own (its user's) limit
     * and its address's hold it up.
     */
    @Nested
    class ASignedInBrowser {

        /** As the known browsers' throttle: 3 per browser, 5 for the server, 6 for the known browsers. */
        private final JoinThrottle throttle = new JoinThrottle(3, 5, 6, Set.of(SHARED), Duration.ofMinutes(10), clock,
                request -> request.getHeader("Known-As") == null ? List.of() : List.of(request.getHeader("Known-As")));

        private static MockHttpServletRequest from(String browser, String knownAs) {
            return ABrowserSomeoneIsKnownOn.from(browser, knownAs);
        }

        private void wrongCode(MockHttpServletRequest request) {
            assertThatThrownBy(() -> throttle.guard(request, () -> {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No campaign with that invitation code");
            })).isInstanceOfSatisfying(ResponseStatusException.class,
                    e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
        }

        @Test
        void joinsThoughBothServerLimitsAreUsedUp() {
            for (int i = 0; i < 5; i++) {
                wrongCode(from("guesser-" + i, null));
            }
            for (int i = 0; i < 6; i++) {
                wrongCode(from("cookie-" + i, "p:" + i));
            }
            assertTooMany(() -> throttle.guard(from("stranger", null), () -> "joined"));
            assertTooMany(() -> throttle.guard(from("guest", "p:new"), () -> "joined"));

            assertThat(throttle.guard(from("cookie", "u:1"), () -> "joined")).isEqualTo("joined");
        }

        /** Accounts cannot be used to stop the others' joins: their wrong codes count towards no server-wide limit. */
        @Test
        void itsWrongCodesFillNeitherServerLimit() {
            for (int i = 0; i < 10; i++) {
                wrongCode(from("cookie-" + i, "u:" + i));
            }

            assertThat(throttle.guard(from("stranger", null), () -> "joined")).isEqualTo("joined");
            assertThat(throttle.guard(from("guest", "p:new"), () -> "joined")).isEqualTo("joined");
        }

        @Test
        void isStillStoppedByItsOwnWrongCodes_whateverItsCookie() {
            for (int i = 0; i < 3; i++) {
                wrongCode(from("cookie-" + i, "u:1"));
            }

            assertTooMany(() -> throttle.guard(from("cookie-new", "u:1"), () -> "joined"));
            assertThat(throttle.guard(from("cookie-new", "u:2"), () -> "joined")).isEqualTo("joined");
        }

        @Test
        void isStillStoppedByItsAddress() {
            JoinThrottle byAddress = new JoinThrottle(3, 5, 6, Set.of(), Duration.ofMinutes(10), clock,
                    request -> List.of(request.getHeader("Known-As")));
            for (int i = 0; i < 3; i++) {
                MockHttpServletRequest request = from("cookie-" + i, "u:" + i);
                request.setRemoteAddr("203.0.113.20");
                assertThatThrownBy(() -> byAddress.guard(request, () -> {
                    throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No campaign with that invitation code");
                })).isInstanceOf(ResponseStatusException.class);
            }
            MockHttpServletRequest another = from("cookie-new", "u:new");
            another.setRemoteAddr("203.0.113.20");

            assertTooMany(() -> byAddress.guard(another, () -> "joined"));
        }

        @Test
        void isTheBrowserWhoseKeysNameAUser() {
            UUID user = UUID.randomUUID();
            ParticipantPrincipal login = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.PLAYER);

            assertThat(JoinThrottle.poolOf(JoinThrottle.knownAs(Optional.of(user), List.of(login))))
                    .isEqualTo(JoinThrottle.Pool.SIGNED_IN);
            assertThat(JoinThrottle.poolOf(JoinThrottle.knownAs(Optional.empty(), List.of(login))))
                    .isEqualTo(JoinThrottle.Pool.KNOWN);
        }
    }
}
