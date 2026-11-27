package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A connection's waiting frames count their bytes and a kilobyte for each command read from them, until each command
 * has left the queue; past the limit nothing more is handed on, and what waits is dropped.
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
}
