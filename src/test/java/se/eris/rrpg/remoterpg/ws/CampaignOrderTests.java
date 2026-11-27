package se.eris.rrpg.remoterpg.ws;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.util.unit.DataSize;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.web.CampaignOrderFilter;
import se.eris.rrpg.remoterpg.web.UploadTurnInterceptor;
import se.eris.rrpg.remoterpg.web.RequestBodyLimit;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** One campaign's changes are handled one at a time, each with its events; other campaigns do not wait. */
class CampaignOrderTests {

    private final CampaignOrder order = new CampaignOrder();
    private final UUID campaign = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();

    /**
     * Whether the campaign's turn is free: another thread tries for it, without waiting, and gives it back when it got
     * it. The attempt has a thread of its own, as a turn held by this thread could be taken again by it; and a thread
     * of the common pool could be its only one on a computer with two cores.
     */
    private boolean free(UUID sessionId) throws Exception {
        AtomicBoolean taken = new AtomicBoolean();
        Thread attempt = Thread.ofVirtual().start(() -> {
            if (order.tryLock(sessionId)) {
                taken.set(true);
                order.unlock(sessionId);
            }
        });
        assertThat(attempt.join(Duration.ofSeconds(5))).as("the attempt ended").isTrue();
        return taken.get();
    }

    /** Runs on a thread of its own, for the same reason as {@link #free}'s attempt. */
    private static CompletableFuture<Void> onItsOwnThread(Runnable task) {
        CompletableFuture<Void> done = new CompletableFuture<>();
        Thread.ofVirtual().start(() -> {
            try {
                task.run();
                done.complete(null);
            } catch (Throwable e) {
                done.completeExceptionally(e);
            }
        });
        return done;
    }

    @Test
    void readsTheCampaignOfADestinationOrAPath() {
        assertThat(CampaignOrder.campaignOf("/app/session/" + campaign + "/map/x/token/move")).isEqualTo(campaign);
        assertThat(CampaignOrder.campaignOf("/api/sessions/" + campaign + "/sheets/1")).isEqualTo(campaign);
        assertThat(CampaignOrder.campaignOf("/api/admin/sessions/" + campaign)).isEqualTo(campaign);
        assertThat(CampaignOrder.campaignOf("/api/sessions/join")).isNull();
        assertThat(CampaignOrder.campaignOf("/api/me")).isNull();
        assertThat(CampaignOrder.campaignOf(null)).isNull();
    }

    @Test
    void aCampaignHasOneTurnAtATime_otherCampaignsDoNotWait() throws Exception {
        order.lock(campaign);
        order.lock(campaign); // the same thread may take it again

        assertThat(free(campaign)).isFalse();
        assertThat(free(other)).isTrue();

        order.unlock(campaign);
        assertThat(free(campaign)).isFalse();
        order.unlock(campaign);
        assertThat(free(campaign)).isTrue();
        order.unlock(campaign); // a turn not held: nothing happens
    }

    private static Message<byte[]> stomp(StompCommand command, String destination) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
        accessor.setDestination(destination);
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    @Test
    void aCommandIsHandledInItsCampaignsTurn() throws Exception {
        CampaignOrderInterceptor interceptor = new CampaignOrderInterceptor(order);
        Message<byte[]> command = stomp(StompCommand.SEND, "/app/session/" + campaign + "/map/m/token/move");

        interceptor.beforeHandle(command, null, null);
        assertThat(free(campaign)).isFalse();
        interceptor.afterMessageHandled(command, null, null, null);
        assertThat(free(campaign)).isTrue();

        // Subscribing changes nothing: it takes no turn
        Message<byte[]> subscribe = stomp(StompCommand.SUBSCRIBE, "/topic/session/" + campaign + "/board/players");
        interceptor.beforeHandle(subscribe, null, null);
        assertThat(free(campaign)).isTrue();
    }

    @Test
    void aChangeOverHttpIsHandledInItsCampaignsTurn_readingAndUploadsAreNot() throws Exception {
        CampaignOrderFilter filter = filter();
        CountDownLatch inside = new CountDownLatch(1);
        CountDownLatch leave = new CountDownLatch(1);
        FilterChain held = (request, response) -> {
            inside.countDown();
            try {
                leave.await(5, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        };

        CompletableFuture<Void> change = onItsOwnThread(() -> {
            try {
                filter.doFilter(loggedIn(new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/stats")),
                        new MockHttpServletResponse(), held);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
        assertThat(inside.await(5, TimeUnit.SECONDS)).isTrue();
        assertThat(free(campaign)).isFalse();
        leave.countDown();
        change.get(5, TimeUnit.SECONDS);
        assertThat(free(campaign)).isTrue();

        // Neither reading nor an upload takes the turn: run inside a turn held elsewhere, they do not wait for it
        order.lock(campaign);
        try {
            for (MockHttpServletRequest request : new MockHttpServletRequest[]{
                    new MockHttpServletRequest("GET", "/api/sessions/" + campaign + "/board"), upload()}) {
                CompletableFuture<Void> passing = onItsOwnThread(() -> {
                    try {
                        filter.doFilter(request, new MockHttpServletResponse(), (rq, rs) -> { });
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                });
                passing.get(2, TimeUnit.SECONDS);
            }
        } finally {
            order.unlock(campaign);
        }
    }

    /** An upload takes the turn once it has arrived, and ends it once it is handled and its events are sent. */
    @Test
    void anUploadIsHandledInItsCampaignsTurn_onceItHasArrived() throws Exception {
        UploadTurnInterceptor interceptor = new UploadTurnInterceptor(order);
        MockHttpServletRequest upload = upload();
        MockHttpServletResponse response = new MockHttpServletResponse();

        assertThat(interceptor.preHandle(upload, response, new Object())).isTrue();
        assertThat(free(campaign)).isFalse();
        interceptor.afterCompletion(upload, response, new Object(), null);
        assertThat(free(campaign)).isTrue();
        interceptor.afterCompletion(upload, response, new Object(), null); // ended once only
        assertThat(order.remembered()).isZero();

        // Neither reading, nor a change the filter has taken the turn for, nor an upload of no campaign takes it here
        MockHttpServletRequest notMultipart = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/stats");
        MockHttpServletRequest library = new MockHttpServletRequest("POST", "/api/library/images");
        library.setContentType("multipart/form-data; boundary=x");
        for (MockHttpServletRequest request : new MockHttpServletRequest[]{
                new MockHttpServletRequest("GET", "/api/sessions/" + campaign + "/board"), notMultipart, library}) {
            interceptor.preHandle(request, response, new Object());
            assertThat(order.remembered()).isZero();
            interceptor.afterCompletion(request, response, new Object(), null);
        }
    }

    private MockHttpServletRequest upload() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/sessions/" + campaign + "/images");
        request.setContentType("multipart/form-data; boundary=x");
        return loggedIn(request);
    }

    /** The request, as a game master of the campaign's. */
    private MockHttpServletRequest loggedIn(MockHttpServletRequest request) {
        request.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.GM));
        return request;
    }

    /** The filter, with the usual largest body and 256 MB of bodies at once. */
    private CampaignOrderFilter filter() {
        return new CampaignOrderFilter(order, DataSize.ofMegabytes(6), DataSize.ofMegabytes(256));
    }

    /**
     * Only a request that may change the campaign waits for its turn: a login of another campaign is refused by the
     * handler, and does not hold up the campaign meanwhile. A browser signed in (an admin, an owner) does wait.
     */
    @Test
    void aLoginOfAnotherCampaignTakesNoTurn_aSignInDoes() throws Exception {
        CampaignOrderFilter filter = filter();
        UploadTurnInterceptor interceptor = new UploadTurnInterceptor(order);
        MockHttpServletRequest change = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/stats");
        change.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), other, Role.GM));
        MockHttpServletRequest upload = upload();
        upload.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), other, Role.GM));
        MockHttpServletRequest stranger = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/stats");
        AtomicInteger handled = new AtomicInteger();

        order.lock(campaign);
        try {
            onItsOwnThread(() -> {
                try {
                    filter.doFilter(change, new MockHttpServletResponse(), (rq, rs) -> handled.incrementAndGet());
                    filter.doFilter(stranger, new MockHttpServletResponse(), (rq, rs) -> handled.incrementAndGet());
                    assertThat(interceptor.preHandle(upload, new MockHttpServletResponse(), new Object())).isTrue();
                    interceptor.afterCompletion(upload, new MockHttpServletResponse(), new Object(), null);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }).get(5, TimeUnit.SECONDS);
        } finally {
            order.unlock(campaign);
        }
        assertThat(handled).hasValue(2);

        MockHttpServletRequest admin = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/stats");
        admin.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), other, Role.GM));
        admin.getSession(true).setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(new DefaultOAuth2User(List.of(),
                        Map.of("sub", "admin"), "sub"), List.of(), "google")));
        AtomicBoolean inTurn = new AtomicBoolean();
        filter.doFilter(admin, new MockHttpServletResponse(), (rq, rs) -> {
            try {
                inTurn.set(!free(campaign));
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
        assertThat(inTurn).isTrue();
    }

    /**
     * The bodies held at once, by every change together, have a limit: a change past it is refused with 503 at once,
     * before its body is read, and one that does not say how large it is counts as the largest body. Once a change has
     * been handled its body no longer counts.
     */
    @Test
    void bodiesPastTheLimitOfAllHeldAtOnceAreRefused() throws Exception {
        CampaignOrderFilter filter = new CampaignOrderFilter(order, DataSize.ofBytes(100), DataSize.ofBytes(150));
        CountDownLatch inside = new CountDownLatch(1);
        CountDownLatch leave = new CountDownLatch(1);
        CompletableFuture<Void> holding = onItsOwnThread(() -> {
            try {
                filter.doFilter(sized(100), new MockHttpServletResponse(), (rq, rs) -> {
                    inside.countDown();
                    try {
                        leave.await(5, TimeUnit.SECONDS);
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                });
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
        assertThat(inside.await(5, TimeUnit.SECONDS)).isTrue();

        MockHttpServletResponse refused = new MockHttpServletResponse();
        AtomicBoolean handled = new AtomicBoolean();
        filter.doFilter(sized(60), refused, (rq, rs) -> handled.set(true));
        assertThat(refused.getStatus()).isEqualTo(503);
        assertThat(refused.getContentAsString()).contains("busy");
        assertThat(handled).isFalse();
        // Another campaign's change, whose turn is free, that fits beside the one held
        MockHttpServletRequest elsewhere = new MockHttpServletRequest("PUT", "/api/sessions/" + other + "/name");
        elsewhere.setContent(new byte[50]);
        elsewhere.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), other, Role.GM));
        filter.doFilter(elsewhere, new MockHttpServletResponse(), (rq, rs) -> handled.set(true));
        assertThat(handled).isTrue();

        leave.countDown();
        holding.get(5, TimeUnit.SECONDS);
        MockHttpServletRequest chunked = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/name") {
            @Override
            public long getContentLengthLong() {
                return -1;
            }
        };
        loggedIn(chunked);
        MockHttpServletResponse answered = new MockHttpServletResponse();
        filter.doFilter(chunked, answered, (rq, rs) -> filter.doFilter(sized(60), (HttpServletResponse) rs,
                (r, s) -> { }));
        assertThat(answered.getStatus()).as("a chunked body counts as the largest").isEqualTo(503);
    }

    /** The bodies held at once have room for the largest body, and are counted in an int's bytes. */
    @Test
    void theLimitOfBodiesHeldAtOnceHoldsTheLargestBody_andIsLessThanTwoGigabytes() {
        assertThatThrownBy(() -> new CampaignOrderFilter(order, DataSize.ofMegabytes(6), DataSize.ofMegabytes(5)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new CampaignOrderFilter(order, DataSize.ofMegabytes(6), DataSize.ofGigabytes(2)))
                .hasMessageContaining("below 2 GB");
    }

    /** A change of the campaign, as its game master, whose body is that many bytes and says so. */
    private MockHttpServletRequest sized(int bytes) {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/name");
        request.setContentType("application/json");
        request.setContent(new byte[bytes]);
        return loggedIn(request);
    }

    @Test
    void aCampaignIsForgottenOnceNobodyHoldsOrWaitsForItsTurn() throws Exception {
        order.lock(campaign);
        order.lock(campaign);
        CompletableFuture<Void> waiting = onItsOwnThread(() -> {
            order.lock(campaign);
            order.unlock(campaign);
        });
        order.unlock(campaign);
        assertThat(order.remembered()).isEqualTo(1);

        order.unlock(campaign);
        waiting.get(5, TimeUnit.SECONDS);
        assertThat(order.remembered()).isZero();

        order.unlock(other); // never taken: nothing to forget, nothing remembered
        assertThat(order.remembered()).isZero();
    }

    @Test
    void tryingForATurnTakesItOnlyWhenItIsFree_andLeavesNothingBehindWhenItIsNot() throws Exception {
        assertThat(order.tryLock(campaign)).isTrue();
        CompletableFuture<Boolean> other = new CompletableFuture<>();
        onItsOwnThread(() -> other.complete(order.tryLock(campaign))).get(5, TimeUnit.SECONDS);
        assertThat(other.get()).isFalse();
        assertThat(order.remembered()).isEqualTo(1);

        order.unlock(campaign);
        assertThat(order.remembered()).isZero();
        assertThat(free(campaign)).isTrue();
    }

    /**
     * Many threads taking and ending turns of the same few campaigns at once: never two in one campaign's turn (a turn
     * forgotten while another thread waits for it would let the next one make a second), and nothing is left behind.
     */
    @Test
    void manyThreadsTakingTurnsAtOnceNeverShareOne_andLeaveNothingBehind() throws Exception {
        List<UUID> campaigns = List.of(campaign, other, UUID.randomUUID());
        Map<UUID, AtomicInteger> inside = campaigns.stream()
                .collect(Collectors.toMap(id -> id, _ -> new AtomicInteger()));
        AtomicBoolean shared = new AtomicBoolean();
        List<Future<?>> workers = new ArrayList<>();
        try (ExecutorService threads = Executors.newFixedThreadPool(8)) {
            for (int t = 0; t < 8; t++) {
                int first = t;
                workers.add(threads.submit(() -> {
                    for (int i = 0; i < 3000; i++) {
                        UUID id = campaigns.get((first + i) % campaigns.size());
                        order.lock(id);
                        try {
                            if (inside.get(id).incrementAndGet() > 1) {
                                shared.set(true);
                            }
                            Thread.onSpinWait();
                            inside.get(id).decrementAndGet();
                        } finally {
                            order.unlock(id);
                        }
                    }
                }));
            }
            for (Future<?> worker : workers) {
                worker.get(30, TimeUnit.SECONDS);
            }
        }

        assertThat(shared).isFalse();
        assertThat(order.remembered()).isZero();
    }

    /** A change whose body, read to its end, counts {@code readToTheEnd} down. */
    private MockHttpServletRequest change(byte[] body, CountDownLatch readToTheEnd) {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/name") {
            @Override
            public ServletInputStream getInputStream() {
                ByteArrayInputStream in = new ByteArrayInputStream(body);
                return new ServletInputStream() {
                    @Override
                    public int read() {
                        return ended(in.read());
                    }

                    @Override
                    public int read(byte[] buffer, int offset, int length) {
                        return ended(in.read(buffer, offset, length));
                    }

                    private int ended(int read) {
                        if (read < 0) {
                            readToTheEnd.countDown();
                        }
                        return read;
                    }

                    @Override
                    public boolean isFinished() {
                        return in.available() == 0;
                    }

                    @Override
                    public boolean isReady() {
                        return true;
                    }

                    @Override
                    public void setReadListener(ReadListener listener) {
                        throw new UnsupportedOperationException();
                    }
                };
            }
        };
        request.setContentType("application/json");
        return loggedIn(request);
    }

    /**
     * The body is read before the change waits for its turn: a client slow to send it holds up only its own request.
     * The handler still gets all of it, from the stream or the reader, with its length.
     */
    @Test
    void aChangeOverHttpIsReadWholeBeforeItWaitsForTheTurn() throws Exception {
        CampaignOrderFilter filter = filter();
        String json = "{\"name\":\"Slow line\"}";
        CountDownLatch readToTheEnd = new CountDownLatch(1);
        AtomicReference<String> fromStream = new AtomicReference<>();
        AtomicReference<String> fromReader = new AtomicReference<>();
        AtomicReference<Long> length = new AtomicReference<>();
        FilterChain handler = (request, response) -> {
            HttpServletRequest http = (HttpServletRequest) request;
            fromStream.set(new String(http.getInputStream().readAllBytes(), StandardCharsets.UTF_8));
            fromReader.set(http.getReader().lines().collect(Collectors.joining()));
            length.set(http.getContentLengthLong());
        };

        CompletableFuture<Void> handled;
        order.lock(campaign);
        try {
            handled = onItsOwnThread(() -> {
                try {
                    filter.doFilter(change(json.getBytes(StandardCharsets.UTF_8), readToTheEnd),
                            new MockHttpServletResponse(), handler);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            assertThat(readToTheEnd.await(5, TimeUnit.SECONDS)).isTrue();
            assertThat(handled).isNotDone();
        } finally {
            order.unlock(campaign);
        }
        handled.get(5, TimeUnit.SECONDS);

        assertThat(fromStream.get()).isEqualTo(json);
        assertThat(fromReader.get()).isEqualTo(json);
        assertThat(length.get()).isEqualTo((long) json.length());
        assertThat(order.remembered()).isZero();
    }

    /** A form's fields are read by the servlet container, before the turn; the request goes on as it is. */
    @Test
    void aFormsFieldsAreReadBeforeTheTurn() throws Exception {
        CampaignOrderFilter filter = filter();
        CountDownLatch fieldsRead = new CountDownLatch(1);
        MockHttpServletRequest form = new MockHttpServletRequest("POST", "/api/sessions/" + campaign + "/x") {
            @Override
            public Map<String, String[]> getParameterMap() {
                fieldsRead.countDown();
                return super.getParameterMap();
            }
        };
        form.setContentType("application/x-www-form-urlencoded");
        form.addParameter("name", "Form");
        loggedIn(form);
        AtomicReference<String> seen = new AtomicReference<>();

        CompletableFuture<Void> handled;
        order.lock(campaign);
        try {
            handled = onItsOwnThread(() -> {
                try {
                    filter.doFilter(form, new MockHttpServletResponse(),
                            (request, response) -> seen.set(request.getParameter("name")));
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            assertThat(fieldsRead.await(5, TimeUnit.SECONDS)).isTrue();
            assertThat(handled).isNotDone();
        } finally {
            order.unlock(campaign);
        }
        handled.get(5, TimeUnit.SECONDS);

        assertThat(seen.get()).isEqualTo("Form");
    }

    /**
     * A body that does not say how large it is and goes past the limit is refused with 413 while it is read, before the
     * turn is taken; the handler never runs.
     */
    @Test
    void aBodyPastTheLimitIsRefusedBeforeTheTurn() throws Exception {
        RequestBodyLimit limit = new RequestBodyLimit(DataSize.ofBytes(16), DataSize.ofBytes(16),
                new StaticListableBeanFactory().getBeanProvider(RequestMappingHandlerMapping.class));
        CampaignOrderFilter filter = filter();
        MockHttpServletRequest unsized = change(new byte[100], new CountDownLatch(1));
        MockHttpServletRequest chunked = new MockHttpServletRequest("PUT", unsized.getRequestURI()) {
            @Override
            public ServletInputStream getInputStream() {
                return unsized.getInputStream();
            }

            @Override
            public long getContentLengthLong() {
                return -1;
            }
        };
        chunked.setContentType("application/json");
        loggedIn(chunked);
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicBoolean handled = new AtomicBoolean();

        limit.doFilter(chunked, response, (rq, rs) -> filter.doFilter(rq, rs, (r, s) -> handled.set(true)));

        assertThat(response.getStatus()).isEqualTo(413);
        assertThat(handled).isFalse();
        assertThat(order.remembered()).isZero();
    }
}
