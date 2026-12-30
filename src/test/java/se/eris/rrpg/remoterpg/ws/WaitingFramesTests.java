package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.stomp.BufferingStompDecoder;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ExecutorSubscribableChannel;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.messaging.support.MessageHeaderAccessor;

import java.lang.ref.WeakReference;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/**
 * A connection's waiting frames count their bytes and a kilobyte for each command read from them, until each command
 * has left the queue; past the limit nothing more is handed on, and what waits is dropped. A closed connection is done
 * once nothing it sent waits any more.
 */
class WaitingFramesTests {

    private final WaitingFrames waiting = new WaitingFrames();
    private final ClientFrames frames = new ClientFrames();
    private final WaitingFrames.Connection connection = new WaitingFrames.Connection();

    /**
     * The commands read from a message and queued: each marked with the message, as the STOMP handler's reading marks
     * it, and given the heart-beat header it sets on each command it queues.
     */
    private List<Message<byte[]>> read(int commands) {
        // The decoder reads every command of the message first, the handler then queues each
        List<StompHeaderAccessor> decoded = new ArrayList<>();
        for (int i = 0; i < commands; i++) {
            StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SEND);
            waiting.initHeaders(accessor);
            decoded.add(accessor);
        }
        List<Message<byte[]>> read = new ArrayList<>();
        for (StompHeaderAccessor accessor : decoded) {
            accessor.setHeader(SimpMessageHeaderAccessor.HEART_BEAT_HEADER, new long[] {0, 0});
            read.add(MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders()));
        }
        return read;
    }

    /** As {@link #read}, but as the handler takes a message it cannot read: none of it is queued. */
    private List<Message<byte[]>> readAsTheHandlerDoes(int commands) {
        try {
            return read(commands);
        } catch (WaitingFrames.TooMuchWaiting e) {
            return List.of();
        }
    }

    /** A frame whose command was read but that the STOMP handler never queued: cut short, say. */
    private void readButNotQueued() {
        waiting.initHeaders(StompHeaderAccessor.create(StompCommand.SEND));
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

    /** What the decoder reads from the connection's message, as the STOMP handler has it read, each command queued. */
    private boolean received(BufferingStompDecoder decoder, ClientFrames.Order order, String message,
                             List<Message<byte[]>> queued) throws Exception {
        byte[] bytes = message.getBytes(StandardCharsets.UTF_8);
        return waiting.receive(connection, bytes.length, () -> frames.reading(order, bytes.length, () -> {
            for (Message<byte[]> command : decoder.decode(ByteBuffer.wrap(bytes))) {
                StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(command, StompHeaderAccessor.class);
                Objects.requireNonNull(accessor).setHeader(SimpMessageHeaderAccessor.HEART_BEAT_HEADER,
                        new long[] {0, 0});
                queued.add(MessageBuilder.createMessage(command.getPayload(), accessor.getMessageHeaders()));
            }
        }));
    }

    private void handled(Message<byte[]> command) {
        waiting.preSend(command, null);
        waiting.afterSendCompletion(command, null, true, null);
    }

    /** The parts before the last are kept with the command, so they count as long as it waits. */
    @Test
    void aCommandSentInPartsCountsAllOfThemUntilItHasBeenHandled() throws Exception {
        frames.setHeaderInitializer(waiting);
        BufferingStompDecoder decoder = new BufferingStompDecoder(frames, 128 * 1024);
        ClientFrames.Order order = new ClientFrames.Order();
        List<Message<byte[]>> queued = new ArrayList<>();
        assertThat(received(decoder, order, "CONNECT\n\n\0", queued)).isTrue();
        handled(queued.removeFirst());
        assertThat(connection.waiting()).isZero();

        String first = "SEND\ndestination:/app/x\n\n" + "x".repeat(50_000);
        assertThat(received(decoder, order, first, queued)).isTrue();
        assertThat(received(decoder, order, "x".repeat(50_000), queued)).isTrue();
        assertThat(queued).isEmpty();
        assertThat(received(decoder, order, "\0", queued)).isTrue();

        assertThat(queued).hasSize(1);
        assertThat(connection.waiting()).isEqualTo(first.length() + 50_001 + WaitingFrames.COMMAND_BYTES
                + WaitingFrames.HEADER_BYTES);
        handled(queued.getFirst());
        assertThat(connection.waiting()).isZero();
    }

    /** However small the last part: what came before it is dropped with the rest once it is too much. */
    @Test
    void manyCommandsSentInPartsAreTooMuch() throws Exception {
        frames.setHeaderInitializer(waiting);
        BufferingStompDecoder decoder = new BufferingStompDecoder(frames, 128 * 1024);
        ClientFrames.Order order = new ClientFrames.Order();
        List<Message<byte[]>> queued = new ArrayList<>();
        received(decoder, order, "CONNECT\n\n\0", queued);
        String first = "SEND\ndestination:/app/x\n\n" + "x".repeat(100_000);
        int fits = (int) (WaitingFrames.MAX_BYTES / 102_000);
        for (int i = 0; i < fits; i++) {
            assertThat(received(decoder, order, first, queued)).isTrue();
            assertThat(received(decoder, order, "\0", queued)).isTrue();
        }
        assertThat(queued).hasSize(fits + 1);

        assertThat(received(decoder, order, first, queued) && received(decoder, order, "\0", queued)
                && received(decoder, order, first, queued) && received(decoder, order, "\0", queued)).isFalse();

        assertThat(queued).allSatisfy(command -> assertThat(waiting.preSend(command, null)).isNull());
        assertThat(connection.waiting()).isZero();
    }

    /** A header of a few bytes takes some hundred in memory; each value of a repeated one is a header too. */
    @Test
    void eachHeaderCounts_andACommandOfNothingElseIsTooMuch() throws Exception {
        frames.setHeaderInitializer(waiting);
        BufferingStompDecoder decoder = new BufferingStompDecoder(frames, 128 * 1024);
        ClientFrames.Order order = new ClientFrames.Order();
        List<Message<byte[]>> queued = new ArrayList<>();
        received(decoder, order, "CONNECT\n\n\0", queued);
        handled(queued.removeFirst());

        String some = "SEND\ndestination:/app/x\na:1\na:2\nb:1\n\n\0";
        assertThat(received(decoder, order, some, queued)).isTrue();
        assertThat(connection.waiting()).isEqualTo(some.length() + WaitingFrames.COMMAND_BYTES
                + 4 * WaitingFrames.HEADER_BYTES);
        handled(queued.removeFirst());
        assertThat(connection.waiting()).isZero();

        String many = IntStream.range(0, 17_000).mapToObj(i -> Integer.toString(i, 36) + ":\n")
                .collect(Collectors.joining("", "SEND\n", "\n\0"));
        assertThat(received(decoder, order, many, queued)).isFalse();

        assertThat(queued).isEmpty();
        assertThat(connection.waiting()).isZero();
    }

    /**
     * Commands read from a small message that come to more than the limit, counted a kilobyte each: the message is
     * refused once read, and the connection's commands are dropped, its later messages refused without being read.
     */
    @Test
    void tooManyCommandsWaitingDropThemAll() throws Exception {
        List<Message<byte[]>> queued = new ArrayList<>();
        int fits = (int) (WaitingFrames.MAX_BYTES / WaitingFrames.COMMAND_BYTES) - 20;
        assertThat(waiting.receive(connection, 10_000, () -> queued.addAll(readAsTheHandlerDoes(fits)))).isTrue();

        assertThat(waiting.receive(connection, 10_000, () -> queued.addAll(readAsTheHandlerDoes(100)))).isFalse();

        assertThat(queued).hasSize(fits);
        AtomicInteger handedOn = new AtomicInteger();
        assertThat(waiting.receive(connection, 1, handedOn::incrementAndGet)).isFalse();
        assertThat(handedOn).hasValue(0);
        assertThat(queued).allSatisfy(command -> assertThat(waiting.preSend(command, null)).isNull());
        assertThat(connection.waiting()).isZero();
    }

    /**
     * A message whose commands come to more than the limit as they are read is not read on: the handler queues none of
     * it, and the connection's waiting commands are dropped.
     */
    @Test
    void aMessageWhoseCommandsGoPastTheLimitAsTheyAreReadIsNotReadOn() throws Exception {
        int tooMany = (int) (WaitingFrames.MAX_BYTES / WaitingFrames.COMMAND_BYTES) * 2;
        AtomicInteger read = new AtomicInteger();

        assertThat(waiting.receive(connection, 30, () -> {
            try {
                for (int i = 0; i < tooMany; i++) {
                    waiting.initHeaders(StompHeaderAccessor.create(StompCommand.ACK));
                    read.incrementAndGet();
                }
            } catch (WaitingFrames.TooMuchWaiting e) {
                // The handler takes it as a message it cannot read, and queues none of it
            }
        })).isFalse();

        assertThat(read).hasValueLessThan((int) (WaitingFrames.MAX_BYTES / WaitingFrames.COMMAND_BYTES));
        assertThat(connection.waiting()).isZero();
        assertThat(waiting.receive(connection, 1, () -> { })).isFalse();
    }

    /**
     * Once a message was not read on, the DISCONNECT the handler makes as it closes the connection, on the same thread
     * while the message is still being received, goes on unmarked: it reaches the channel and ends the connection.
     */
    @Test
    void theDisconnectMadeAsTheConnectionClosesGoesOn() throws Exception {
        int tooMany = (int) (WaitingFrames.MAX_BYTES / WaitingFrames.COMMAND_BYTES) * 2;
        List<StompHeaderAccessor> disconnects = new ArrayList<>();

        waiting.receive(connection, 30, () -> {
            try {
                for (int i = 0; i < tooMany; i++) {
                    waiting.initHeaders(StompHeaderAccessor.create(StompCommand.ACK));
                }
            } catch (WaitingFrames.TooMuchWaiting e) {
                StompHeaderAccessor disconnect = StompHeaderAccessor.create(StompCommand.DISCONNECT);
                waiting.initHeaders(disconnect);
                disconnects.add(disconnect);
            }
        });

        assertThat(disconnects).singleElement().satisfies(disconnect -> {
            assertThat(disconnect.getHeader(WaitingFrames.HEADER)).isNull();
            Message<byte[]> sent = MessageBuilder.createMessage(new byte[0], disconnect.getMessageHeaders());
            assertThat(waiting.preSend(sent, null)).isSameAs(sent);
        });
    }

    @Test
    void aMessageThatWouldGoPastTheLimitIsNotHandedOn() throws Exception {
        AtomicInteger handedOn = new AtomicInteger();

        assertThat(waiting.receive(connection, WaitingFrames.MAX_BYTES + 1, handedOn::incrementAndGet)).isFalse();

        assertThat(handedOn).hasValue(0);
        assertThat(connection.waiting()).isZero();
    }

    /**
     * A command sent on to the channel's handlers counts until each of them has handled it, whichever hears first: the
     * handlers, or the sending of how many they are.
     */
    @Test
    void aCommandSentOnCountsUntilEachHandlerHasHandledIt() throws Exception {
        ExecutorSubscribableChannel channel = new ExecutorSubscribableChannel();
        channel.subscribe(_ -> { });
        channel.subscribe(_ -> { });
        List<Message<byte[]>> queued = new ArrayList<>();
        waiting.receive(connection, 30, () -> queued.addAll(read(2)));
        Message<byte[]> first = queued.getFirst();
        Message<byte[]> second = queued.getLast();

        waiting.afterSendCompletion(first, channel, true, null);
        waiting.afterMessageHandled(first, channel, null, null);
        assertThat(connection.waiting()).isEqualTo(30 + 2 * WaitingFrames.COMMAND_BYTES);
        waiting.afterMessageHandled(first, channel, null, null);
        assertThat(connection.waiting()).isEqualTo(30 + WaitingFrames.COMMAND_BYTES);

        waiting.afterMessageHandled(second, channel, null, null);
        waiting.afterMessageHandled(second, channel, null, null);
        assertThat(connection.waiting()).isEqualTo(30 + WaitingFrames.COMMAND_BYTES);
        waiting.afterSendCompletion(second, channel, true, null);
        assertThat(connection.waiting()).isZero();
    }

    /** A command refused or failed on its way into the channel no longer counts. */
    @Test
    void aCommandRefusedOnItsWayIntoTheChannelNoLongerCounts() throws Exception {
        ExecutorSubscribableChannel channel = new ExecutorSubscribableChannel();
        channel.subscribe(_ -> { });
        List<Message<byte[]>> queued = new ArrayList<>();
        waiting.receive(connection, 30, () -> queued.addAll(read(2)));

        waiting.afterSendCompletion(queued.getFirst(), channel, false, null);
        waiting.afterSendCompletion(queued.getLast(), channel, true, new IllegalStateException("failed"));

        assertThat(connection.waiting()).isZero();
    }

    /**
     * A command still waiting keeps nothing of the other commands read from its message: once handled, their headers
     * are let go of.
     */
    @Test
    void aCommandWaitingKeepsNothingOfTheOtherCommandsOfItsMessage() throws Exception {
        List<Message<byte[]>> queued = new ArrayList<>();
        waiting.receive(connection, 30, () -> queued.addAll(read(3)));
        Message<byte[]> stillWaiting = queued.removeLast();
        List<WeakReference<Object>> handled = new ArrayList<>();
        for (Message<byte[]> command : queued) {
            waiting.afterSendCompletion(command, null, true, null);
            handled.add(new WeakReference<>(command.getHeaders()));
        }
        queued.clear();

        await().atMost(Duration.ofSeconds(10)).until(() -> {
            System.gc();
            return handled.stream().allMatch(headers -> headers.get() == null);
        });
        assertThat(connection.waiting()).isEqualTo(30 + WaitingFrames.COMMAND_BYTES);
        waiting.afterSendCompletion(stillWaiting, null, true, null);
        assertThat(connection.waiting()).isZero();
    }

    /**
     * A command that has reached the channel while its message is handed on is left to its handlers, whatever its
     * headers say: it counts until they have handled it.
     */
    @Test
    void aCommandThatReachedTheChannelCountsUntilItsHandlersAreDone() throws Exception {
        ExecutorSubscribableChannel channel = new ExecutorSubscribableChannel();
        channel.subscribe(_ -> { });
        List<Message<byte[]>> sent = new ArrayList<>();

        waiting.receive(connection, 30, () -> {
            StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SEND);
            waiting.initHeaders(accessor);
            Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
            assertThat(waiting.preSend(message, channel)).isSameAs(message);
            waiting.afterSendCompletion(message, channel, true, null);
            sent.add(message);
        });

        assertThat(connection.waiting()).isEqualTo(30 + WaitingFrames.COMMAND_BYTES);
        waiting.afterMessageHandled(sent.getFirst(), channel, null, null);
        assertThat(connection.waiting()).isZero();
    }

    /** A command read but never queued counts nothing once its message has been handed on; those queued still do. */
    @Test
    void aCommandReadButNeverQueuedCountsNothingOnceItsMessageIsHandedOn() throws Exception {
        List<Message<byte[]>> queued = new ArrayList<>();
        AtomicInteger done = new AtomicInteger();

        assertThat(waiting.receive(connection, 30, () -> {
            readButNotQueued();
            queued.addAll(read(1));
            readButNotQueued();
        })).isTrue();

        assertThat(connection.waiting()).isEqualTo(30 + WaitingFrames.COMMAND_BYTES);
        connection.closed(done::incrementAndGet);
        assertThat(done).hasValue(0);
        waiting.afterSendCompletion(queued.getFirst(), null, true, null);
        assertThat(done).hasValue(1);
    }

    /**
     * A command sent on at once while its message is handed on, without the heart-beat header (the DISCONNECT of a
     * connection that ended meanwhile), is counted out once, as it is sent.
     */
    @Test
    void aCommandSentOnAtOnceWhileItsMessageIsHandedOnIsCountedOutOnce() throws Exception {
        assertThat(waiting.receive(connection, 30, () -> {
            StompHeaderAccessor disconnect = StompHeaderAccessor.create(StompCommand.DISCONNECT);
            waiting.initHeaders(disconnect);
            Message<byte[]> message = MessageBuilder.createMessage(new byte[0], disconnect.getMessageHeaders());
            assertThat(waiting.preSend(message, null)).isSameAs(message);
            waiting.afterSendCompletion(message, null, true, null);
        })).isTrue();

        assertThat(connection.waiting()).isZero();
        AtomicInteger done = new AtomicInteger();
        connection.closed(done::incrementAndGet);
        assertThat(done).hasValue(1);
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
        int fits = (int) (WaitingFrames.MAX_BYTES / WaitingFrames.COMMAND_BYTES) - 20;
        AtomicInteger done = new AtomicInteger();
        waiting.receive(connection, 10_000, () -> queued.addAll(readAsTheHandlerDoes(fits)));
        waiting.receive(connection, 10_000, () -> queued.addAll(readAsTheHandlerDoes(100)));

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
                meet(start);
                waiting.afterSendCompletion(queued.getFirst(), null, true, null);
            });

            meet(start);
            closing.closed(done::incrementAndGet);
            leaving.join();

            assertThat(done).as("round %d", round).hasValue(1);
        }
    }

    private static void meet(CyclicBarrier barrier) {
        try {
            barrier.await();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
