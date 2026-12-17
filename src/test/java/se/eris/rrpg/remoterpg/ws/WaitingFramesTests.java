package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A connection's waiting frames count their bytes and a kilobyte for each command read from them, until each command
 * has left the queue; past the limit nothing more is handed on, and what waits is dropped. A closed connection is done
 * once nothing it sent waits any more.
 */
class WaitingFramesTests {

    private final WaitingFrames waiting = new WaitingFrames();
    private final WaitingFrames.Connection connection = new WaitingFrames.Connection();

    /** The commands read from a message: each marked with the message, as the STOMP handler's reading marks it. */
    private List<Message<byte[]>> read(int commands) {
        List<Message<byte[]>> read = new ArrayList<>();
        for (int i = 0; i < commands; i++) {
            StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SEND);
            waiting.initHeaders(accessor);
            read.add(MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders()));
        }
        return read;
    }

    @Test
    void eachCommandCountsAKilobyteUntilItHasLeftTheQueue() throws Exception {
        List<Message<byte[]>> queued = new ArrayList<>();

        assertThat(waiting.receive(connection, 30, () -> queued.addAll(read(3)))).isTrue();

        assertThat(connection.waiting()).isEqualTo(30 + 3 * WaitingFrames.COMMAND_BYTES);
        for (Message<byte[]> command : queued) {
            assertThat(waiting.preSend(command, null)).isSameAs(command);
            waiting.afterSendCompletion(command, null, true, null);
        }
        assertThat(connection.waiting()).isZero();
        // A message with no whole command in it counts nothing once it has been read
        assertThat(waiting.receive(connection, 100, () -> { })).isTrue();
        assertThat(connection.waiting()).isZero();
    }

    /**
     * Commands read from a small message that come to more than the limit, counted a kilobyte each: the message is
     * refused once read, and the connection's commands are dropped, its later messages refused without being read.
     */
    @Test
    void tooManyCommandsWaitingDropThemAll() throws Exception {
        List<Message<byte[]>> queued = new ArrayList<>();
        int tooMany = (int) (WaitingFrames.MAX_BYTES / WaitingFrames.COMMAND_BYTES) + 1;

        assertThat(waiting.receive(connection, 10_000, () -> queued.addAll(read(tooMany)))).isFalse();

        AtomicInteger handedOn = new AtomicInteger();
        assertThat(waiting.receive(connection, 1, handedOn::incrementAndGet)).isFalse();
        assertThat(handedOn).hasValue(0);
        assertThat(queued).allSatisfy(command -> assertThat(waiting.preSend(command, null)).isNull());
        assertThat(connection.waiting()).isZero();
    }

    @Test
    void aMessageThatWouldGoPastTheLimitIsNotHandedOn() throws Exception {
        AtomicInteger handedOn = new AtomicInteger();

        assertThat(waiting.receive(connection, WaitingFrames.MAX_BYTES + 1, handedOn::incrementAndGet)).isFalse();

        assertThat(handedOn).hasValue(0);
        assertThat(connection.waiting()).isZero();
    }

    @Test
    void aConnectionClosedWithNothingWaitingIsDoneAtOnce_andCountsNothingMoreIn() throws Exception {
        AtomicInteger done = new AtomicInteger();

        connection.closed(done::incrementAndGet);

        assertThat(done).hasValue(1);
        AtomicInteger handedOn = new AtomicInteger();
        assertThat(waiting.receive(connection, 10, handedOn::incrementAndGet)).isFalse();
        assertThat(handedOn).hasValue(0);
        assertThat(connection.waiting()).isZero();
        assertThat(done).hasValue(1);
    }

    @Test
    void aConnectionClosedWithCommandsWaitingIsDoneOnceTheyHaveLeftTheQueue_once() throws Exception {
        List<Message<byte[]>> queued = new ArrayList<>();
        AtomicInteger done = new AtomicInteger();
        waiting.receive(connection, 30, () -> queued.addAll(read(2)));

        connection.closed(done::incrementAndGet);

        assertThat(done).hasValue(0);
        waiting.afterSendCompletion(queued.getFirst(), null, true, null);
        assertThat(done).hasValue(0);
        waiting.afterSendCompletion(queued.getLast(), null, true, null);
        assertThat(done).hasValue(1);
        connection.closed(done::incrementAndGet);
        assertThat(done).hasValue(1);
    }

    /** Closed for having too much waiting, the connection is done once what waited has been dropped. */
    @Test
    void aConnectionWithTooMuchWaitingIsDoneOnceWhatWaitedIsDropped() throws Exception {
        List<Message<byte[]>> queued = new ArrayList<>();
        int tooMany = (int) (WaitingFrames.MAX_BYTES / WaitingFrames.COMMAND_BYTES) + 1;
        AtomicInteger done = new AtomicInteger();
        waiting.receive(connection, 10_000, () -> queued.addAll(read(tooMany)));

        connection.closed(done::incrementAndGet);

        assertThat(done).hasValue(0);
        queued.forEach(command -> waiting.preSend(command, null));
        assertThat(done).hasValue(1);
    }

    /** The connection closing as its last command leaves the queue, on another thread: done once, whichever is first. */
    @Test
    void aConnectionClosingAsItsLastCommandLeavesIsDoneOnce() throws Exception {
        for (int round = 0; round < 2_000; round++) {
            WaitingFrames.Connection closing = new WaitingFrames.Connection();
            List<Message<byte[]>> queued = new ArrayList<>();
            waiting.receive(closing, 10, () -> queued.addAll(read(1)));
            AtomicInteger done = new AtomicInteger();
            CyclicBarrier start = new CyclicBarrier(2);
            Thread leaving = Thread.ofPlatform().start(() -> {
                await(start);
                waiting.afterSendCompletion(queued.getFirst(), null, true, null);
            });

            await(start);
            closing.closed(done::incrementAndGet);
            leaving.join();

            assertThat(done).as("round %d", round).hasValue(1);
        }
    }

    private static void await(CyclicBarrier barrier) {
        try {
            barrier.await();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
