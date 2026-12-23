package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageHeaderAccessor;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The order {@link ClientFrames} keeps a connection's frames to, message by message. */
@ExtendWith(OutputCaptureExtension.class)
class ClientFramesTests {

    private static final String CONNECT = "CONNECT\naccept-version:1.2\nheart-beat:0,0\n\n\0";
    private static final String SUBSCRIBE = "SUBSCRIBE\nid:sub-1\ndestination:/user/queue/errors\n\n\0";
    private static final String SEND = "SEND\ndestination:/app/x\n\n{}\0";
    private static final String DISCONNECT = "DISCONNECT\nreceipt:bye\n\n\0";
    /** A heart-beat, sent as a message of its own (after a frame, an end of line belongs to the frame). */
    private static final String HEART_BEAT = "\n";

    private final ClientFrames frames = new ClientFrames();
    private final ClientFrames.Order order = new ClientFrames.Order();

    /** The commands of the frames that go on from the message (null for a heart-beat). */
    private List<StompCommand> read(String message) throws Exception {
        List<Message<byte[]>> decoded = new ArrayList<>();
        frames.reading(order, () -> decoded.addAll(
                frames.decode(ByteBuffer.wrap(message.getBytes(StandardCharsets.UTF_8)))));
        List<StompCommand> commands = new ArrayList<>();
        for (Message<byte[]> frame : decoded) {
            commands.add(Objects.requireNonNull(MessageHeaderAccessor.getAccessor(frame, StompHeaderAccessor.class))
                    .getCommand());
        }
        return commands;
    }

    @Test
    void theFramesTheAppsClientSendsGoOn() throws Exception {
        assertThat(read(CONNECT)).containsExactly(StompCommand.CONNECT);
        assertThat(read(SUBSCRIBE + SEND)).containsExactly(StompCommand.SUBSCRIBE, StompCommand.SEND);
        assertThat(read(HEART_BEAT)).containsExactly((StompCommand) null);
        assertThat(read(DISCONNECT)).containsExactly(StompCommand.DISCONNECT);

        assertThat(order.outOfOrder()).isFalse();
    }

    /**
     * Each frame before CONNECT would be refused by the STOMP handler with an ERROR line in the log: none of the
     * message goes on, the connection is marked, and nothing it sends after that goes on either.
     */
    @ParameterizedTest
    @ValueSource(strings = {SEND, SUBSCRIBE, DISCONNECT})
    void nothingGoesOnFromAFrameBeforeConnect(String first) throws Exception {
        assertThat(read(first + SEND.repeat(500) + CONNECT)).isEmpty();
        assertThat(order.outOfOrder()).isTrue();

        assertThat(read(CONNECT + SEND)).isEmpty();
    }

    /**
     * The STOMP handler would log an ERROR with a stack trace for each, beginning with the frame's first characters as
     * they came: here one WARN line in plain text, and the connection is closed.
     */
    @ParameterizedTest
    @ValueSource(strings = {"connect\naccept-version:1.2\n\n\0", "SEND\ndestination\n\n\0",
            "CONNECT\u001b]0;x\u0007\n\n\0"})
    void aFrameThatCannotBeRead_endsTheMessage_withOneLineInPlainText(String unreadable, CapturedOutput output)
            throws Exception {
        assertThat(read(CONNECT)).containsExactly(StompCommand.CONNECT);

        assertThat(read(SEND + unreadable + SEND)).isEmpty();

        assertThat(order.outOfOrder()).isTrue();
        assertThat(read(SEND)).isEmpty();
        assertThat(output.getAll()).containsOnlyOnce("cannot be read, so its connection is closed")
                .doesNotContain("\u001b", "\u0007").doesNotContain("Exception\n\tat ");
    }

    @Test
    void anUnreadableFrameOutsideAConnectionsReading_isLeftToTheHandler() {
        assertThatThrownBy(() -> frames.decode(ByteBuffer.wrap("connect\n\n\0".getBytes(StandardCharsets.UTF_8))))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void anErrorsTextIsLoggedPlain_andShort() {
        assertThat(ClientFrames.plain(new IllegalStateException("a\u001b[2Jb\nc"))).isEqualTo(
                "IllegalStateException: a?[2Jb?c");
        assertThat(ClientFrames.plain(new IllegalStateException("x".repeat(500)))).hasSize(203).endsWith("...");
    }

    @Test
    void aHeartBeatBeforeConnectIsOutOfOrderToo() throws Exception {
        assertThat(read(HEART_BEAT)).isEmpty();
        assertThat(order.outOfOrder()).isTrue();

        assertThat(read(CONNECT)).isEmpty();
    }

    @Test
    void aSecondConnectEndsTheMessageThere() throws Exception {
        assertThat(read(CONNECT + SEND + "STOMP\naccept-version:1.2\n\n\0" + SEND)).containsExactly(
                StompCommand.CONNECT, StompCommand.SEND);
        assertThat(order.outOfOrder()).isTrue();
    }

    /**
     * After its DISCONNECT a client may still send a heart-beat before it closes, which is dropped; anything else is out
     * of order, as a command after it would still be handled: it and the rest of its message are dropped.
     */
    @Test
    void nothingButHeartBeatsMayFollowADisconnect() throws Exception {
        read(CONNECT);
        assertThat(read(SEND + DISCONNECT)).containsExactly(StompCommand.SEND, StompCommand.DISCONNECT);
        assertThat(read(HEART_BEAT)).isEmpty();
        assertThat(order.outOfOrder()).isFalse();

        assertThat(read(HEART_BEAT + SUBSCRIBE + SEND)).isEmpty();
        assertThat(order.outOfOrder()).isTrue();
    }

    @Test
    void aDisconnectNamingADestinationIsADisconnectToo() throws Exception {
        assertThat(read(CONNECT + "DISCONNECT\ndestination:/topic/x\n\n\0" + SEND)).containsExactly(
                StompCommand.CONNECT, StompCommand.DISCONNECT);
        assertThat(order.outOfOrder()).isTrue();
    }

    /**
     * A message whose reading was stopped for too much waiting holds no frames, rather than being one the STOMP handler
     * cannot read, which it would log as an error.
     */
    @Test
    void aMessageStoppedForTooMuchWaitingHoldsNoFrames() throws Exception {
        frames.setHeaderInitializer(accessor -> {
            if (StompCommand.SEND.equals(((StompHeaderAccessor) accessor).getCommand())) {
                throw new WaitingFrames.TooMuchWaiting();
            }
        });

        assertThat(read(CONNECT + SEND)).isEmpty();
    }

    /** Frames not read for a connection (none of the server's are) go on as Spring's decoder reads them. */
    @Test
    void framesReadForNoConnectionGoOnAsTheyAre() {
        List<Message<byte[]>> decoded = frames.decode(ByteBuffer.wrap((SEND + CONNECT + CONNECT)
                .getBytes(StandardCharsets.UTF_8)));

        assertThat(decoded).hasSize(3);
    }
}
