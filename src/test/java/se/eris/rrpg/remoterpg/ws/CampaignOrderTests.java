package se.eris.rrpg.remoterpg.ws;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import org.apache.commons.logging.LogFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.annotation.support.SimpAnnotationMethodMessageHandler;
import org.springframework.messaging.simp.broker.OrderedMessageChannelDecorator;
import org.springframework.messaging.simp.broker.SimpleBrokerMessageHandler;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.simp.user.UserDestinationMessageHandler;
import org.springframework.messaging.support.ExecutorSubscribableChannel;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.util.unit.DataSize;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.web.CampaignOrderFilter;
import se.eris.rrpg.remoterpg.web.RequestBodyLimit;
import se.eris.rrpg.remoterpg.web.UploadTurnInterceptor;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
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
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** One campaign's changes are handled one at a time, each with its events; other campaigns do not wait. */
class CampaignOrderTests {

    private final CampaignOrder order = new CampaignOrder();
    private final InboundGuard guard = mock(InboundGuard.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    /** Who is signed in on each request: nobody, unless a test says so. */
    private final UserAccess users = mock(UserAccess.class);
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
        assertThat(CampaignOrder.campaignOf("/api/me/logins/" + UUID.randomUUID() + "/schedule/sessions/" + campaign
                + "/cancel")).as("a planned session").isNull();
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
        accessor.setSessionId("connection");
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    @Test
    void aTurnIsTakenWithinTheTimeGiven_orNotAtAll() throws Exception {
        CampaignOrder order = new CampaignOrder();
        UUID campaign = UUID.randomUUID();
        order.lock(campaign);
        CompletableFuture<Boolean> soon = CompletableFuture.supplyAsync(() -> order.tryLock(campaign, Duration.ofMillis(20)));
        assertThat(soon.get(10, TimeUnit.SECONDS)).isFalse();

        CompletableFuture<Boolean> later = CompletableFuture.supplyAsync(() -> {
            boolean taken = order.tryLock(campaign, Duration.ofSeconds(10));
            order.unlock(campaign);
            return taken;
        });
        order.unlock(campaign);
        assertThat(later.get(10, TimeUnit.SECONDS)).isTrue();
        assertThat(order.remembered()).isZero();
    }

    @Test
    void aCommandIsHandledInItsCampaignsTurn() throws Exception {
        CampaignOrderInterceptor interceptor = new CampaignOrderInterceptor(order, guard, events);
        MessageHandler app = mock(SimpAnnotationMethodMessageHandler.class);
        Message<byte[]> command = stomp(StompCommand.SEND, "/app/session/" + campaign + "/map/m/token/move");
        when(guard.stillHolds(command)).thenReturn(true);

        interceptor.beforeHandle(command, null, app);
        assertThat(free(campaign)).isFalse();
        interceptor.afterMessageHandled(command, null, app, null);
        assertThat(free(campaign)).isTrue();

        // Subscribing changes nothing: it takes no turn
        Message<byte[]> subscribe = stomp(StompCommand.SUBSCRIBE, "/topic/session/" + campaign + "/board/players");
        interceptor.beforeHandle(subscribe, null, app);
        assertThat(free(campaign)).isTrue();
    }

    /**
     * The sender is checked in the turn, not before it. A command whose sender's login holds no more is dropped, and
     * so is one whose check fails, which its sender is told; the turn ends then.
     */
    @Test
    void aCommandWhoseSenderNoLongerHoldsInTheTurnIsDropped_andTheTurnEnded() throws Exception {
        CampaignOrderInterceptor interceptor = new CampaignOrderInterceptor(order, guard, events);
        MessageHandler app = mock(SimpAnnotationMethodMessageHandler.class);
        Message<byte[]> command = stomp(StompCommand.SEND, "/app/session/" + campaign + "/roll");
        AtomicBoolean checkedInTurn = new AtomicBoolean();
        AtomicBoolean closedOutsideTurn = new AtomicBoolean();
        doAnswer(_ -> {
            closedOutsideTurn.set(free(campaign));
            return null;
        }).when(guard).closeEnded(command);
        when(guard.stillHolds(command)).thenAnswer(_ -> {
            checkedInTurn.set(!free(campaign));
            return false;
        });

        Message<?> dropped = interceptor.beforeHandle(command, null, app);
        assertDropped(dropped);
        interceptor.afterMessageHandled(dropped, null, app, null);
        assertThat(checkedInTurn).isTrue();
        assertThat(closedOutsideTurn).isTrue();
        assertThat(order.remembered()).isZero();

        Message<byte[]> failing = stomp(StompCommand.SEND, "/app/session/" + campaign + "/roll");
        IllegalStateException noAnswer = new IllegalStateException("no answer");
        when(guard.stillHolds(failing)).thenThrow(noAnswer);
        verify(events, never()).publishEvent(any(Object.class));
        assertDropped(interceptor.beforeHandle(failing, null, app));
        verify(events).publishEvent(new CampaignOrderInterceptor.NotChecked("connection", noAnswer));
        assertThat(order.remembered()).isZero();
    }

    /** Spring's handlers pass by what has no destination; the rest of it is as it was. */
    private static void assertDropped(Message<?> message) {
        StompHeaderAccessor headers = StompHeaderAccessor.wrap(message);
        assertThat(headers.getDestination()).isNull();
        assertThat(headers.getCommand()).isEqualTo(StompCommand.SEND);
        assertThat(headers.getSessionId()).isEqualTo("connection");
    }

    /** After a command that was dropped, the connection's next one is handled, as the channel hands them on in order. */
    @Test
    void theNextCommandOfAConnectionIsHandledAfterOneThatWasDropped() {
        // On threads of their own, as in the app: on the sender's, Spring goes on by itself after one that throws
        ExecutorSubscribableChannel channel = new ExecutorSubscribableChannel(Thread::startVirtualThread);
        channel.addInterceptor(new CampaignOrderInterceptor(order, guard, events));
        OrderedMessageChannelDecorator.configureInterceptor(channel, true);
        SimpAnnotationMethodMessageHandler app = mock(SimpAnnotationMethodMessageHandler.class);
        List<String> handled = new CopyOnWriteArrayList<>();
        doAnswer(call -> handled.add(String.valueOf(SimpMessageHeaderAccessor.getDestination(
                call.<Message<?>>getArgument(0).getHeaders())))).when(app).handleMessage(any());
        channel.subscribe(app);
        when(guard.stillHolds(any())).thenThrow(new IllegalStateException("no answer")).thenReturn(false, true);
        doThrow(new IllegalStateException("nor can they be told")).when(events).publishEvent(any(Object.class));
        OrderedMessageChannelDecorator connection = new OrderedMessageChannelDecorator(channel,
                LogFactory.getLog(CampaignOrderTests.class));

        for (String command : List.of("first", "second", "third")) {
            StompHeaderAccessor headers = StompHeaderAccessor.create(StompCommand.SEND);
            headers.setDestination("/app/session/" + campaign + "/" + command);
            headers.setSessionId("connection");
            headers.setLeaveMutable(true);
            connection.send(MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders()));
        }

        await().until(() -> handled.size() == 3 && order.remembered() == 0);
        assertThat(handled).containsExactly("null", "null", "/app/session/" + campaign + "/third");
    }

    /**
     * The channel hands a command to the broker and the handler of the users' destinations too, which pass a command
     * to /app/... by: the turn is taken for the app's handler alone, not once for each of them.
     */
    @Test
    void aCommandTakesTheTurnForTheAppsHandlerAlone() throws Exception {
        CampaignOrderInterceptor interceptor = new CampaignOrderInterceptor(order, guard, events);
        Message<byte[]> command = stomp(StompCommand.SEND, "/app/session/" + campaign + "/map/m/token/move");

        for (MessageHandler other : List.of(mock(SimpleBrokerMessageHandler.class),
                mock(UserDestinationMessageHandler.class))) {
            interceptor.beforeHandle(command, null, other);
            assertThat(free(campaign)).as("no turn taken for " + other).isTrue();
            interceptor.afterMessageHandled(command, null, other, null);
            assertThat(order.remembered()).isZero();
        }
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
        UploadTurnInterceptor interceptor = new UploadTurnInterceptor(order, users, Duration.ofSeconds(10));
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
        return new CampaignOrderFilter(order, users, DataSize.ofMegabytes(6), DataSize.ofMegabytes(256));
    }

    /**
     * Only a request that may change the campaign waits for its turn: a login of another campaign is refused by the
     * handler, and does not hold up the campaign meanwhile. A browser signed in (an admin, an owner) does wait.
     */
    @Test
    void aLoginOfAnotherCampaignTakesNoTurn_aSignInDoes() throws Exception {
        CampaignOrderFilter filter = filter();
        UploadTurnInterceptor interceptor = new UploadTurnInterceptor(order, users, Duration.ofSeconds(10));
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
        when(users.currentSignIn(admin)).thenReturn(Optional.of(new UserAccess.SignedIn(
                Users.Account.google("admin", "admin@example.com", true, "Admin"),
                new AppUser("admin@example.com", "Admin", "Admin"), Users.ServerRole.ADMIN)));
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

    /** Handles the request in the filter on a thread of its own, holding it in the handler until {@code leave}. */
    private CompletableFuture<Void> holdingIn(CampaignOrderFilter filter, MockHttpServletRequest request,
                                              CountDownLatch inside, CountDownLatch leave) {
        return onItsOwnThread(() -> {
            try {
                filter.doFilter(request, new MockHttpServletResponse(), (rq, rs) -> {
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
    }

    /**
     * The bodies held at once, by every change together, have a limit: a change past it is refused with 503 at once,
     * without being handled. Once a change has been handled its body no longer counts, nor does a refused one's.
     */
    @Test
    void bodiesPastTheLimitOfAllHeldAtOnceAreRefused() throws Exception {
        CampaignOrderFilter filter = new CampaignOrderFilter(order, users, DataSize.ofBytes(100),
                DataSize.ofBytes(150));
        CountDownLatch inside = new CountDownLatch(1);
        CountDownLatch leave = new CountDownLatch(1);
        CompletableFuture<Void> holding = holdingIn(filter, sized(100), inside, leave);
        assertThat(inside.await(5, TimeUnit.SECONDS)).isTrue();

        MockHttpServletResponse refused = new MockHttpServletResponse();
        AtomicBoolean handled = new AtomicBoolean();
        filter.doFilter(sized(60), refused, (rq, rs) -> handled.set(true));
        assertThat(refused.getStatus()).isEqualTo(503);
        assertThat(refused.getHeader("Retry-After")).isEqualTo("5");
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
        // Every body held so far no longer counts: a body of 100 and, while it is held, one of 50 that does not say
        // how large it is fill the limit to the byte
        MockHttpServletRequest chunked = new MockHttpServletRequest("PUT", "/api/sessions/" + other + "/name") {
            @Override
            public long getContentLengthLong() {
                return -1;
            }
        };
        chunked.setContent(new byte[50]);
        chunked.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), other, Role.GM));
        AtomicReference<Integer> read = new AtomicReference<>();
        MockHttpServletResponse outer = new MockHttpServletResponse();
        MockHttpServletResponse inner = new MockHttpServletResponse();
        filter.doFilter(sized(100), outer, (rq, rs) -> filter.doFilter(chunked, inner,
                (r, s) -> read.set(r.getInputStream().readAllBytes().length)));
        assertThat(outer.getStatus()).isEqualTo(200);
        assertThat(inner.getStatus()).isEqualTo(200);
        assertThat(read.get()).as("the inner change was handled, with all its body").isEqualTo(50);
    }

    /**
     * A body counts only with what has arrived of it, not with what it says it will be: a client slow to send its body
     * holds no more than it has sent, however large it says the body is.
     */
    @Test
    void aBodyCountsWithWhatHasArrivedOfIt() throws Exception {
        CampaignOrderFilter filter = new CampaignOrderFilter(order, users, DataSize.ofBytes(100),
                DataSize.ofBytes(150));
        CountDownLatch firstSent = new CountDownLatch(1);
        CountDownLatch sendTheRest = new CountDownLatch(1);
        MockHttpServletRequest slow = new MockHttpServletRequest("PUT", "/api/sessions/" + other + "/name") {
            @Override
            public long getContentLengthLong() {
                return 100;
            }

            @Override
            public ServletInputStream getInputStream() {
                return new ServletInputStream() {
                    private int part;

                    @Override
                    public int read() {
                        throw new UnsupportedOperationException();
                    }

                    @Override
                    public int read(byte[] buffer, int offset, int length) {
                        part++;
                        if (part == 2) {
                            firstSent.countDown();
                            try {
                                sendTheRest.await(5, TimeUnit.SECONDS);
                            } catch (InterruptedException e) {
                                Thread.currentThread().interrupt();
                            }
                        }
                        return part == 1 ? 60 : part == 2 ? 40 : -1;
                    }

                    @Override
                    public boolean isFinished() {
                        return part > 2;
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
        slow.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), other, Role.GM));
        AtomicReference<Long> slowLength = new AtomicReference<>();
        CompletableFuture<Void> sending = onItsOwnThread(() -> {
            try {
                filter.doFilter(slow, new MockHttpServletResponse(),
                        (rq, rs) -> slowLength.set(rq.getContentLengthLong()));
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
        assertThat(firstSent.await(5, TimeUnit.SECONDS)).isTrue();

        // 60 bytes have arrived of the 100 it says: 90 more fit, 100 do not
        AtomicInteger handled = new AtomicInteger();
        MockHttpServletResponse fits = new MockHttpServletResponse();
        filter.doFilter(sized(90), fits, (rq, rs) -> handled.incrementAndGet());
        MockHttpServletResponse refused = new MockHttpServletResponse();
        filter.doFilter(sized(100), refused, (rq, rs) -> handled.incrementAndGet());
        assertThat(fits.getStatus()).isEqualTo(200);
        assertThat(refused.getStatus()).isEqualTo(503);
        assertThat(handled).hasValue(1);

        sendTheRest.countDown();
        sending.get(5, TimeUnit.SECONDS);
        assertThat(slowLength.get()).isEqualTo(100L);
    }

    /** The bodies held at once have room for the largest body, and are counted in an int's bytes. */
    @Test
    void theLimitOfBodiesHeldAtOnceHoldsTheLargestBody_andIsLessThanTwoGigabytes() {
        assertThatThrownBy(() -> new CampaignOrderFilter(order, users, DataSize.ofMegabytes(6),
                DataSize.ofMegabytes(5)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new CampaignOrderFilter(order, users, DataSize.ofMegabytes(6),
                DataSize.ofGigabytes(2)))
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
     * A form's body is read for its fields as the servlet container would read it: not one larger than a form may be,
     * and no more fields than there may be, the query's counted first; many fields of one name are read quickly.
     */
    @Test
    void aFormsBodyIsReadWithinTheServersLimitsForForms() throws Exception {
        CampaignOrderFilter filter = new CampaignOrderFilter(order, users, DataSize.ofMegabytes(6),
                DataSize.ofMegabytes(256), DataSize.ofKilobytes(64), 1000);
        AtomicReference<HttpServletRequest> seen = new AtomicReference<>();
        MockHttpServletRequest many = new MockHttpServletRequest("POST", "/api/sessions/" + campaign + "/x");
        many.setContentType("application/x-www-form-urlencoded");
        many.addParameter("a", "query");
        many.setContent("a&".repeat(30_000).getBytes(StandardCharsets.UTF_8));
        loggedIn(many);

        filter.doFilter(many, new MockHttpServletResponse(), (request, _) -> seen.set((HttpServletRequest) request));

        assertThat(seen.get().getParameterValues("a")).hasSize(1000).startsWith("query", "");
        MockHttpServletRequest large = new MockHttpServletRequest("POST", "/api/sessions/" + campaign + "/x");
        large.setContentType("application/x-www-form-urlencoded");
        large.addParameter("q", "query");
        large.setContent(("b=1&c=" + "x".repeat(64 * 1024)).getBytes(StandardCharsets.UTF_8));
        loggedIn(large);

        filter.doFilter(large, new MockHttpServletResponse(), (request, _) -> seen.set((HttpServletRequest) request));

        assertThat(seen.get().getParameterMap()).containsOnlyKeys("q");
        // Fields that cannot be decoded count too
        MockHttpServletRequest malformed = new MockHttpServletRequest("POST", "/api/sessions/" + campaign + "/x");
        malformed.setContentType("application/x-www-form-urlencoded");
        malformed.setContent(("%=x&".repeat(1000) + "ok=1").getBytes(StandardCharsets.UTF_8));
        loggedIn(malformed);

        filter.doFilter(malformed, new MockHttpServletResponse(),
                (request, _) -> seen.set((HttpServletRequest) request));

        assertThat(seen.get().getParameter("ok")).isNull();
    }

    /** A form's body sent with another method than POST is not read for fields, as the servlet container reads none. */
    @ParameterizedTest
    @ValueSource(strings = {"PUT", "PATCH", "DELETE"})
    void aFormSentWithAnotherMethodIsNotReadForFields(String method) throws Exception {
        MockHttpServletRequest form = new MockHttpServletRequest(method, "/api/sessions/" + campaign + "/x");
        form.setContentType("application/x-www-form-urlencoded");
        form.addParameter("q", "query");
        form.setContent("b=1".getBytes(StandardCharsets.UTF_8));
        loggedIn(form);
        AtomicReference<HttpServletRequest> seen = new AtomicReference<>();

        filter().doFilter(form, new MockHttpServletResponse(), (request, _) -> seen.set((HttpServletRequest) request));

        assertThat(seen.get().getParameterMap()).containsOnlyKeys("q");
    }

    /**
     * A form's body is read here, counted as any other body, and its fields are given after the query's, as the servlet
     * container would; one that cannot be decoded is left out.
     */
    @Test
    void aFormsBodyGivesItsFieldsAfterTheQuerys() throws Exception {
        MockHttpServletRequest form = new MockHttpServletRequest("POST", "/api/sessions/" + campaign + "/x");
        form.setContentType("application/x-www-form-urlencoded");
        form.setCharacterEncoding("UTF-8");
        form.addParameter("name", "Query");
        form.setContent("name=Body+%C3%A4&flag&=nameless&bad=%zz&&note=x%3Dy".getBytes(StandardCharsets.UTF_8));
        loggedIn(form);
        AtomicReference<HttpServletRequest> seen = new AtomicReference<>();

        filter().doFilter(form, new MockHttpServletResponse(), (request, _) -> seen.set((HttpServletRequest) request));

        HttpServletRequest handled = seen.get();
        assertThat(handled.getParameterValues("name")).containsExactly("Query", "Body ä");
        assertThat(handled.getParameter("name")).isEqualTo("Query");
        assertThat(handled.getParameter("flag")).isEmpty();
        assertThat(handled.getParameter("note")).isEqualTo("x=y");
        assertThat(handled.getParameter("bad")).isNull();
        assertThat(handled.getParameterValues("bad")).isNull();
        assertThat(Collections.list(handled.getParameterNames())).containsExactly("name", "flag", "note");
        assertThat(handled.getParameterMap()).containsOnlyKeys("name", "flag", "note");
        // A body that is no form has the request's own fields
        MockHttpServletRequest json = sized(10);
        json.addParameter("view", "gm");
        filter().doFilter(json, new MockHttpServletResponse(), (request, _) -> seen.set((HttpServletRequest) request));
        assertThat(seen.get().getParameter("view")).isEqualTo("gm");
        assertThat(seen.get().getParameterValues("view")).containsExactly("gm");
        assertThat(Collections.list(seen.get().getParameterNames())).containsExactly("view");
        assertThat(seen.get().getParameterMap()).containsOnlyKeys("view");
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
