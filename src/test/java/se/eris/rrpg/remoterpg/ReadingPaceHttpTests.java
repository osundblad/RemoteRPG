package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.JsonNode;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.zip.Deflater;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * What a client sends over the WebSocket is read at a pace, whatever it sends: the messages the app is handed, counted
 * as unpacked and by the time they take, and the pings Tomcat answers itself. By a client that writes its own frames,
 * as Java's own neither compresses nor sends many pings at once.
 */
@ApplicationTest
class ReadingPaceHttpTests {

    private static final int COMPRESSED_TEXT = 0xC1;
    private static final int PING = 0x89;
    private static final int PONG = 0x8A;
    private static final int CLOSE = 0x88;
    /** What is sent counts as three times what is read at once, and that much a second: read in two seconds or more. */
    private static final int COUNTED = 6 * 1024 * 1024;
    /** Less than those two seconds, and far more than reading it takes without a pace. */
    private static final Duration AT_LEAST = Duration.ofMillis(1800);

    @LocalServerPort
    int port;

    private HttpTestClient guest;
    private JsonNode place;
    private Socket socket;
    private DataInputStream in;

    @BeforeEach
    void joinAndConnect() throws Exception {
        guest = new HttpTestClient(port);
        place = HttpTestClient.json(guest.post("/api/sessions",
                "{\"sessionName\":\"Pace\",\"displayName\":\"GM\"}"));
        connect();
    }

    private void connect() throws Exception {
        socket = new Socket("localhost", port);
        socket.setSoTimeout(90_000);
        in = new DataInputStream(socket.getInputStream());
        write(("GET /ws?participant=" + place.get("participantId").asString() + " HTTP/1.1\r\nHost: localhost:" + port
                + "\r\nCookie: " + guest.cookieHeader() + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                + "Sec-WebSocket-Extensions: permessage-deflate; client_no_context_takeover\r\n"
                + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII));
        StringBuilder head = new StringBuilder();
        while (!head.toString().endsWith("\r\n\r\n")) {
            head.append((char) in.readUnsignedByte());
        }
        assertThat(head.toString()).startsWith("HTTP/1.1 101").containsIgnoringCase("permessage-deflate");
        write(frame(COMPRESSED_TEXT, deflated("CONNECT\naccept-version:1.2\nheart-beat:0,0\n\n\0")));
    }

    @AfterEach
    void close() throws IOException {
        socket.close();
    }

    @Test
    void compressedMessagesCountAsUnpacked() throws Exception {
        String beats = "\n".repeat(120_000);
        byte[] message = frame(COMPRESSED_TEXT, deflated(beats));
        assertThat(message).as("next to nothing to send").hasSizeLessThan(500);

        long start = System.nanoTime();
        send(message, COUNTED / beats.length() + 1);
        write(frame(PING, new byte[]{'e'}));
        awaitPong((byte) 'e');

        assertThat(Duration.ofNanos(System.nanoTime() - start)).isGreaterThan(AT_LEAST);
    }

    @Test
    void pingsCountToo() throws Exception {
        long start = System.nanoTime();
        send(frame(PING, new byte[0]), COUNTED / 1024);
        write(frame(PING, new byte[]{'e'}));
        awaitPong((byte) 'e');

        assertThat(Duration.ofNanos(System.nanoTime() - start)).isGreaterThan(AT_LEAST);
    }

    /** A message whose parts unpack to nothing counts by the time that takes. */
    @Test
    void whatUnpacksToNothingCountsByItsTime() throws Exception {
        byte[] empty = new byte[60_000];
        for (int i = 0; i < empty.length; i += 2) {
            empty[i] = 3; // a last block, with nothing in it
        }
        // More than the 32 KB that unpacking looks back on, in a message that goes on
        byte[] start = deflated("\n".repeat(40_000));
        byte[] flushed = Arrays.copyOf(start, start.length + 4); // with the four bytes a message's end leaves out
        flushed[flushed.length - 2] = -1;
        flushed[flushed.length - 1] = -1;
        write(frame(COMPRESSED_TEXT & 0x7F, flushed));

        long sent = System.nanoTime();
        send(frame(0, empty), 45);
        write(frame(PING, new byte[]{'e'}));
        awaitPong((byte) 'e');

        // About 0.9 s of work on a fast machine, of which all but 0.2 s takes four times as long
        assertThat(Duration.ofNanos(System.nanoTime() - sent)).isGreaterThan(Duration.ofSeconds(1));
    }

    /** What a participant may have done at once is theirs, not each connection's: connecting again brings none back. */
    @Test
    void whoConnectsAgainHasNoMoreThanWasLeft() throws Exception {
        // Counts as twice what may be done at once, sent bit by bit so that not too much waits to be handled
        for (int i = 0; i < 28; i++) {
            sendCommands(500);
            Thread.sleep(20);
        }
        write(frame(PING, new byte[]{'a'}));
        awaitPong((byte) 'a');
        socket.close();
        connect();

        long sent = System.nanoTime();
        sendCommands(3500);
        write(frame(PING, new byte[]{'b'}));
        awaitPong((byte) 'b');

        // Counts as about 0.1 s of work, which takes four times as long
        assertThat(Duration.ofNanos(System.nanoTime() - sent)).isGreaterThan(Duration.ofMillis(200));
    }

    /** Neither its thread nor its buffers wait for the time of what the client still sent. */
    @Test
    void aConnectionTheServerClosesIsGoneSoon_howeverMuchItHasSent() throws Exception {
        for (int i = 0; i < 40; i++) {
            sendCommands(500);
            Thread.sleep(20);
        }
        ByteArrayOutputStream rest = new ByteArrayOutputStream();
        rest.write(frame(COMPRESSED_TEXT, deflated("CONNECT\naccept-version:1.2\n\n\0"))); // a second one: refused
        for (int i = 0; i < 1000; i++) {
            rest.write(frame(PING, new byte[0]));
        }
        long sent = System.nanoTime();
        write(rest.toByteArray());

        assertThatThrownBy(() -> {
            while (true) {
                in.readUnsignedByte(); // up to the end of the connection, past the server's close
            }
        }).isInstanceOf(IOException.class).isNotInstanceOf(SocketTimeoutException.class);
        assertThat(Duration.ofNanos(System.nanoTime() - sent)).isLessThan(Duration.ofSeconds(15));
    }

    private void sendCommands(int count) throws IOException {
        write(frame(COMPRESSED_TEXT, deflated("ACK\n\n\0".repeat(count))));
    }

    private void write(byte[] bytes) throws IOException {
        socket.getOutputStream().write(bytes);
    }

    private void send(byte[] frame, int times) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        for (int i = 0; i < times; i++) {
            all.write(frame);
        }
        write(all.toByteArray());
    }

    /** Reads what the server sends (its answer to CONNECT too) until its answer to the ping that held {@code data}. */
    private void awaitPong(byte data) throws IOException {
        while (true) {
            int first = in.readUnsignedByte();
            int length = in.readUnsignedByte();
            byte[] payload = new byte[length == 126 ? in.readUnsignedShort() : length];
            in.readFully(payload);
            assertThat(first).as("closed").isNotEqualTo(CLOSE);
            if (first == PONG && payload.length == 1 && payload[0] == data) {
                return;
            }
        }
    }

    /** A client's frame of at most 64 KB, masked with zeros. */
    private static byte[] frame(int first, byte[] payload) {
        ByteArrayOutputStream frame = new ByteArrayOutputStream();
        frame.write(first);
        if (payload.length < 126) {
            frame.write(0x80 | payload.length);
        } else {
            frame.write(0x80 | 126);
            frame.write(payload.length >> 8);
            frame.write(payload.length);
        }
        frame.writeBytes(new byte[4]);
        frame.writeBytes(payload);
        return frame.toByteArray();
    }

    /** The text as permessage-deflate sends it: without the four bytes that end what is flushed. */
    private static byte[] deflated(String text) {
        try (Deflater deflater = new Deflater(Deflater.BEST_COMPRESSION, true)) {
            deflater.setInput(text.getBytes(StandardCharsets.UTF_8));
            byte[] bytes = new byte[10_000];
            int length = deflater.deflate(bytes, 0, bytes.length, Deflater.SYNC_FLUSH);
            return Arrays.copyOf(bytes, length - 4);
        }
    }
}
