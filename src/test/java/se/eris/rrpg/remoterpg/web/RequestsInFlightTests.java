package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/** Each caller has at most so many requests handled at once; more wait for a while, then are refused with 429. */
class RequestsInFlightTests {

    private static final String SHARED = "192.168.65.1";

    /** Two at once per caller, a third waits 200 ms at most. */
    private final RequestsInFlight limit = new RequestsInFlight(2, Duration.ofMillis(200), Set.of(" " + SHARED, ""));
    /** Lets the requests held in {@link #held} end. */
    private final CountDownLatch leave = new CountDownLatch(1);
    private final CountDownLatch entered = new CountDownLatch(2);
    private final List<CompletableFuture<MockHttpServletResponse>> under = new ArrayList<>();
    private final AtomicInteger handled = new AtomicInteger();

    @AfterEach
    void letTheHeldRequestsEnd() {
        leave.countDown();
        under.forEach(CompletableFuture::join);
    }

    /** A handler that counts the request, and holds it until {@link #leave}. */
    private final FilterChain held = (_, _) -> {
        handled.incrementAndGet();
        entered.countDown();
        try {
            leave.await(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    };

    private static MockHttpServletRequest from(MockHttpSession session, String address, String path) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", path);
        request.setSession(session);
        request.setRemoteAddr(address);
        return request;
    }

    /** Sends the request on a thread of its own, to the held handler. */
    private CompletableFuture<MockHttpServletResponse> holding(MockHttpServletRequest request) {
        CompletableFuture<MockHttpServletResponse> answered = new CompletableFuture<>();
        Thread.ofVirtual().start(() -> {
            try {
                MockHttpServletResponse response = new MockHttpServletResponse();
                limit.doFilter(request, response, held);
                answered.complete(response);
            } catch (Exception e) {
                answered.completeExceptionally(e);
            }
        });
        under.add(answered);
        return answered;
    }

    private MockHttpServletResponse send(MockHttpServletRequest request) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        limit.doFilter(request, response, (_, _) -> handled.incrementAndGet());
        return response;
    }

    @Test
    void aCallersRequestPastTheLimitIsRefusedOnceItHasWaited_othersAreNot() throws Exception {
        MockHttpSession browser = new MockHttpSession();
        holding(from(browser, "203.0.113.1", "/api/sessions/x/images/y"));
        holding(from(browser, "203.0.113.1", "/api/sessions/x/images/z"));
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();

        MockHttpServletResponse refused = send(from(browser, "203.0.113.1", "/api/me/logins"));

        assertThat(refused.getStatus()).isEqualTo(429);
        assertThat(refused.getContentAsString()).contains("Too many requests at once");
        assertThat(refused.getHeader("Retry-After")).isEqualTo("5");
        assertThat(handled).hasValue(2);
        // Another browser at the same address, a browser without a session, and the app's files go on
        assertThat(send(from(new MockHttpSession(), "203.0.113.1", "/api/me/logins")).getStatus()).isEqualTo(200);
        assertThat(send(from(null, "203.0.113.1", "/ws")).getStatus()).isEqualTo(200);
        assertThat(send(from(browser, "203.0.113.1", "/main.js")).getStatus()).isEqualTo(200);
        assertThat(handled).hasValue(5);
    }

    /** One that waited is marked so, to be checked again before its handler (BodyArrivedCheck); one that did not, not. */
    @Test
    void aRequestThatWaitsIsHandledOnceOneOfTheCallersOthersEnds() throws Exception {
        MockHttpSession browser = new MockHttpSession();
        RequestsInFlight patient = new RequestsInFlight(1, Duration.ofSeconds(5), Set.of());
        CountDownLatch inside = new CountDownLatch(1);
        CountDownLatch end = new CountDownLatch(1);
        CompletableFuture<Void> first = new CompletableFuture<>();
        AtomicBoolean firstWaited = new AtomicBoolean(true);
        AtomicBoolean secondWaited = new AtomicBoolean();
        Thread.ofVirtual().start(() -> {
            try {
                patient.doFilter(from(browser, "203.0.113.1", "/api/a"), new MockHttpServletResponse(), (request, _) -> {
                    firstWaited.set(RequestsInFlight.waited((HttpServletRequest) request));
                    inside.countDown();
                    try {
                        end.await(5, TimeUnit.SECONDS);
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                });
                first.complete(null);
            } catch (Exception e) {
                first.completeExceptionally(e);
            }
        });
        assertThat(inside.await(5, TimeUnit.SECONDS)).isTrue();

        CompletableFuture<Integer> second = new CompletableFuture<>();
        AtomicBoolean secondHandled = new AtomicBoolean();
        Thread.ofVirtual().start(() -> {
            try {
                MockHttpServletResponse response = new MockHttpServletResponse();
                patient.doFilter(from(browser, "203.0.113.1", "/api/b"), response, (request, _) -> {
                    secondWaited.set(RequestsInFlight.waited((HttpServletRequest) request));
                    secondHandled.set(true);
                });
                second.complete(response.getStatus());
            } catch (Exception e) {
                second.completeExceptionally(e);
            }
        });
        // The second waits for the first, and is not handled meanwhile
        await().atMost(Duration.ofSeconds(5)).until(() -> patient.waiting() == 1);
        assertThat(secondHandled).isFalse();
        end.countDown();

        assertThat(second.get(5, TimeUnit.SECONDS)).isEqualTo(200);
        assertThat(secondHandled).isTrue();
        assertThat(firstWaited).isFalse();
        assertThat(secondWaited).isTrue();
        first.get(5, TimeUnit.SECONDS);
        assertThat(patient.callers()).isZero();
        assertThat(patient.waiting()).isZero();
    }

    /** Without a session, a caller is its address, unless that address stands for many people. */
    @Test
    void anAddressOfItsOwnIsACaller_aSharedOneIsNot() throws Exception {
        holding(from(null, "203.0.113.2", "/api/auth/status"));
        holding(from(null, "203.0.113.2", "/oauth2/authorization/google"));
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();

        assertThat(send(from(null, "203.0.113.2", "/api/sessions/join")).getStatus()).isEqualTo(429);
        assertThat(send(from(null, "203.0.113.3", "/api/sessions/join")).getStatus()).isEqualTo(200);
        assertThat(limit.callers()).isEqualTo(1);
        for (int i = 0; i < 3; i++) {
            holding(from(null, SHARED, "/api/sessions/join"));
        }
        await().atMost(Duration.ofSeconds(5)).until(() -> handled.get() == 6);
    }

    /** Every open page asks for the notices each minute, without a session: others at its address do not matter. */
    @Test
    void readingTheNoticesIsNotCounted_anythingElseThereIs() throws Exception {
        String address = "203.0.113.4";
        holding(from(null, address, "/api/sessions/join"));
        holding(from(null, address, "/api/sessions/join"));
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();

        assertThat(send(from(null, address, "/api/notices")).getStatus()).isEqualTo(200);
        assertThat(send(from(new MockHttpSession(), address, "/api/notices")).getStatus()).isEqualTo(200);
        assertThat(send(from(null, address, "/api/notices/x")).getStatus()).isEqualTo(429);
        MockHttpServletRequest post = from(null, address, "/api/notices");
        post.setMethod("POST");
        assertThat(send(post).getStatus()).isEqualTo(429);
    }

    @Test
    void aCallerIsForgottenOnceTheirRequestsHaveEnded() throws Exception {
        MockHttpSession browser = new MockHttpSession();
        send(from(browser, "203.0.113.1", "/api/me/logins"));
        send(from(null, "203.0.113.1", "/api/me/logins"));

        assertThat(limit.callers()).isZero();
    }

    /** A request whose thread is interrupted while it waits is refused as one that waited too long; it stays so. */
    @Test
    void aRequestInterruptedWhileItWaitsIsRefused() throws Exception {
        Thread.currentThread().interrupt();
        MockHttpServletResponse refused = send(from(new MockHttpSession(), "203.0.113.1", "/api/me/logins"));

        assertThat(Thread.interrupted()).isTrue();
        assertThat(refused.getStatus()).isEqualTo(429);
        assertThat(handled).hasValue(0);
        assertThat(limit.callers()).isZero();
    }
}
