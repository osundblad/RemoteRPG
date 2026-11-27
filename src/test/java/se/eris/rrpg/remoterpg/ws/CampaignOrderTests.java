package se.eris.rrpg.remoterpg.ws;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.util.unit.DataSize;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.web.CampaignOrderFilter;
import se.eris.rrpg.remoterpg.web.UploadTurnInterceptor;
import se.eris.rrpg.remoterpg.web.RequestBodyLimit;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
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
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/** One campaign's changes are handled one at a time, each with its events; other campaigns do not wait. */
class CampaignOrderTests {

    private final CampaignOrder order = new CampaignOrder();
    private final UUID campaign = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();

    /**
     * Whether the campaign's turn can be taken from another thread within a moment (taking it and giving it back). The
     * attempt has a thread of its own: one still waiting for a turn would otherwise hold a thread of the common pool,
     * which on a computer with two cores is its only one, and every later task of every test would wait behind it.
     */
    private boolean free(UUID sessionId) throws Exception {
        CompletableFuture<Void> attempt = new CompletableFuture<>();
        Thread.ofVirtual().start(() -> {
            order.lock(sessionId);
            order.unlock(sessionId);
            attempt.complete(null);
        });
        try {
            attempt.get(300, TimeUnit.MILLISECONDS);
            return true;
        } catch (TimeoutException busy) {
            return false;
        }
    }

    /** Runs on a thread of its own, for the same reason as {@link #free}. */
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
        CampaignOrderFilter filter = new CampaignOrderFilter(order);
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
                filter.doFilter(new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/stats"),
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
        return request;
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
        return request;
    }

    /**
     * The body is read before the change waits for its turn: a client slow to send it holds up only its own request.
     * The handler still gets all of it, from the stream or the reader, with its length.
     */
    @Test
    void aChangeOverHttpIsReadWholeBeforeItWaitsForTheTurn() throws Exception {
        CampaignOrderFilter filter = new CampaignOrderFilter(order);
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
        CampaignOrderFilter filter = new CampaignOrderFilter(order);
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
        RequestBodyLimit limit = new RequestBodyLimit(DataSize.ofBytes(16),
                new StaticListableBeanFactory().getBeanProvider(RequestMappingHandlerMapping.class));
        CampaignOrderFilter filter = new CampaignOrderFilter(order);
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
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicBoolean handled = new AtomicBoolean();

        limit.doFilter(chunked, response, (rq, rs) -> filter.doFilter(rq, rs, (r, s) -> handled.set(true)));

        assertThat(response.getStatus()).isEqualTo(413);
        assertThat(handled).isFalse();
        assertThat(order.remembered()).isZero();
    }
}
