package se.eris.rrpg.remoterpg.ws;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import se.eris.rrpg.remoterpg.web.CampaignOrderFilter;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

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

    private MockHttpServletRequest upload() {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/sessions/" + campaign + "/images");
        request.setContentType("multipart/form-data; boundary=x");
        return request;
    }
}
