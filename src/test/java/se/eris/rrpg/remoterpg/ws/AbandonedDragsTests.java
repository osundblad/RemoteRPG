package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.service.StoredPositions;
import se.eris.rrpg.remoterpg.service.StoredPositions.Kind;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** A drag that ends without its final move is put right with where the item is stored, for everybody. */
class AbandonedDragsTests {

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final UnfinishedDrags drags = new UnfinishedDrags(now::get);
    private final StoredPositions positions = mock(StoredPositions.class);
    private final BoardEventPublisher publisher = mock(BoardEventPublisher.class);
    private final CampaignOrder order = new CampaignOrder();
    private final AbandonedDrags abandoned = new AbandonedDrags(drags, positions, publisher, order,
            Runnable::run);

    private final UUID alice = UUID.randomUUID();
    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();
    private final UUID pc = UUID.randomUUID();
    private final BoardEvent stored = BoardEvent.tokenMoved(mapId, mock(TokenDto.class), true);

    private void step(UUID item, String socket) {
        drags.moved(alice, item, Kind.TOKEN, sessionId, mapId, socket, false);
    }

    private static SessionDisconnectEvent closed(String socketId) {
        StompHeaderAccessor headers = StompHeaderAccessor.create(StompCommand.DISCONNECT);
        headers.setSessionId(socketId);
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
        return new SessionDisconnectEvent(new Object(), message, socketId, CloseStatus.GOING_AWAY);
    }

    @Test
    void aClosedConnectionsDragIsPutRight_andOnlyItsOwn() {
        UUID crate = UUID.randomUUID();
        step(pc, "s1");
        step(crate, "s2");
        when(positions.settled(sessionId, mapId, Kind.TOKEN, pc)).thenReturn(stored);

        abandoned.onDisconnect(closed("s1"));

        verify(publisher).publish(sessionId, stored);
        verify(positions, never()).settled(sessionId, mapId, Kind.TOKEN, crate);
        assertThat(drags.from("s1")).isEmpty();
        assertThat(drags.from("s2")).hasSize(1);
        assertThat(order.remembered()).isZero(); // the campaign's turn was taken and ended
    }

    /** A refused move ends the drag under way at once, in the caller's turn, and everybody sees where it is stored. */
    @Test
    void aDragWhoseMoveWasRefusedIsPutRightAtOnce() {
        step(pc, "s1");
        when(positions.settled(sessionId, mapId, Kind.TOKEN, pc)).thenReturn(stored);

        abandoned.refused(alice, pc);

        verify(publisher).publish(sessionId, stored);
        assertThat(drags.from("s1")).isEmpty();
        assertThat(order.remembered()).isZero(); // no turn taken: the command that was refused holds it
    }

    /** No drag under way (a made-up id, another player's drag, one ended already): nothing is sent. */
    @Test
    void aRefusedMoveWithoutADragOfTheirsUnderWaySendsNothing() {
        step(pc, "s1");

        abandoned.refused(UUID.randomUUID(), pc);
        abandoned.refused(alice, UUID.randomUUID());

        verifyNoInteractions(positions, publisher);
        assertThat(drags.from("s1")).hasSize(1);
    }

    /** The item is gone meanwhile (its removal went out already): the drag ends, and nothing more is sent. */
    @Test
    void aRefusedDragOfSomethingGoneEndsWithoutAMove() {
        step(pc, "s1");

        abandoned.refused(alice, pc);

        verifyNoInteractions(publisher);
        assertThat(drags.from("s1")).isEmpty();
    }

    @Test
    void aDragThatEndedWithItsFinalMoveIsLeftAlone() {
        step(pc, "s1");
        drags.moved(alice, pc, Kind.TOKEN, sessionId, mapId, "s1", true);

        abandoned.onDisconnect(closed("s1"));
        abandoned.sweep();

        verifyNoInteractions(positions, publisher);
    }

    @Test
    void theSweepPutsRightOnlyDragsThatSentNothingForLong() {
        UUID crate = UUID.randomUUID();
        step(pc, "s1");
        now.addAndGet(AbandonedDrags.IDLE_MS - 5_000);
        step(crate, "s1"); // held still lately: not abandoned
        now.addAndGet(5_001);
        when(positions.settled(sessionId, mapId, Kind.TOKEN, pc)).thenReturn(stored);

        abandoned.sweep();

        verify(publisher).publish(sessionId, stored);
        verify(positions, never()).settled(sessionId, mapId, Kind.TOKEN, crate);
        assertThat(drags.from("s1")).extracting(UnfinishedDrags.Drag::itemId).containsExactly(crate);
    }

    /** The sweep shares its thread with every scheduled task: it does not wait for a campaign's turn held long. */
    @Test
    @Timeout(10) // waiting for the turn, as the sweep did, would never end
    void theSweepLeavesTheDragsOfACampaignWhoseTurnIsHeld_forItsNextRound() throws Exception {
        step(pc, "s1");
        now.addAndGet(AbandonedDrags.IDLE_MS + 1);
        when(positions.settled(sessionId, mapId, Kind.TOKEN, pc)).thenReturn(stored);
        CountDownLatch held = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        Thread importing = Thread.ofVirtual().start(() -> {
            order.lock(sessionId);
            held.countDown();
            try {
                release.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } finally {
                order.unlock(sessionId);
            }
        });
        assertThat(held.await(5, TimeUnit.SECONDS)).isTrue();

        abandoned.sweep();
        verifyNoInteractions(publisher);
        assertThat(drags.from("s1")).hasSize(1);

        release.countDown();
        importing.join(5_000);
        abandoned.sweep();
        verify(publisher).publish(sessionId, stored);
        assertThat(drags.from("s1")).isEmpty();
        assertThat(order.remembered()).isZero();
    }

    /**
     * Whoever closes a connection does not wait for the turn of the campaign it dragged in: they may have others to
     * close. The drag is put right once the turn is free.
     */
    @Test
    @Timeout(10) // waiting for the turn, as it did, would never end
    void aConnectionClosesWhileTheCampaignsTurnIsHeld_itsDragIsPutRightOnceTheTurnIsFree() throws Exception {
        AbandonedDrags asInTheApp = new AbandonedDrags(drags, positions, publisher, order);
        step(pc, "s1");
        when(positions.settled(sessionId, mapId, Kind.TOKEN, pc)).thenReturn(stored);
        Thread closing;
        order.lock(sessionId);
        try {
            closing = Thread.ofVirtual().start(() -> asInTheApp.onDisconnect(closed("s1")));

            assertThat(closing.join(Duration.ofSeconds(5))).as("closed while the turn is held").isTrue();
            verifyNoInteractions(publisher);
        } finally {
            order.unlock(sessionId);
        }

        verify(publisher, timeout(5_000)).publish(sessionId, stored);
        assertThat(drags.from("s1")).isEmpty();
    }

    @Test
    void anItemDeletedMeanwhileSendsNothing() {
        step(pc, "s1");

        abandoned.onDisconnect(closed("s1"));

        verify(publisher, never()).publish(any(), any());
        assertThat(drags.from("s1")).isEmpty();
    }

    @Test
    void aFailureIsNotPassedOnAndEndsTheTurn() {
        step(pc, "s1");
        when(positions.settled(sessionId, mapId, Kind.TOKEN, pc)).thenThrow(new IllegalStateException("database"));

        abandoned.onDisconnect(closed("s1"));

        assertThat(order.remembered()).isZero();
        assertThat(drags.from("s1")).isEmpty();
    }
}
