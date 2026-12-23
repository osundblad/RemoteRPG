package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The WebSocket's handshake with a header or parameters that cannot be read is refused, without a line in the server's
 * log.
 */
@ApplicationTest
@ExtendWith(OutputCaptureExtension.class)
class MalformedHandshakeHttpTests {

    @LocalServerPort
    int port;

    /** The first line of the answer to a handshake at the address with the header, by a campaign's game master. */
    private String handshake(String address, String header) throws Exception {
        HttpTestClient gm = new HttpTestClient(port);
        assertThat(gm.post("/api/sessions", "{\"sessionName\":\"Log\",\"displayName\":\"Morgan\"}").statusCode())
                .isEqualTo(200);
        return upgrade(address, gm.cookieHeader(), header);
    }

    /** Written by hand: Java's own client sends no malformed one. */
    private String upgrade(String address, String cookies, String header) throws IOException {
        try (Socket socket = new Socket("localhost", port)) {
            socket.setSoTimeout(5_000);
            socket.getOutputStream().write(("GET " + address + " HTTP/1.1\r\nHost: localhost:" + port
                    + "\r\nCookie: " + cookies + "\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\n"
                    + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n" + header + "\r\n\r\n")
                    .getBytes(StandardCharsets.ISO_8859_1));
            return new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.ISO_8859_1))
                    .readLine();
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"Origin: http://[zz]", "Sec-WebSocket-Extensions: ;",
            "Origin: http://localhost:99999999999", "Origin: http://localhost:{sent-by-a-guest}"})
    void aHeaderThatCannotBeReadIsRefused(String header, CapturedOutput output) throws Exception {
        assertThat(handshake("/ws", header)).startsWith("HTTP/1.1 400");
        assertThat(output.getAll()).doesNotContain("HandshakeFailureException").doesNotContain("Servlet.service()");
    }

    static Stream<String> unreadable() {
        return Stream.of("=sent-by-a-guest", "x=%FF", "x=1&".repeat(1001));
    }

    /** A name that is empty, text that is no UTF-8, and more than the 1000 there may be. */
    @ParameterizedTest
    @MethodSource("unreadable")
    void parametersThatCannotBeReadAreRefused(String query, CapturedOutput output) throws Exception {
        assertThat(handshake("/ws?" + query, "Origin: http://localhost:" + port)).startsWith("HTTP/1.1 4");
        assertThat(output.getAll()).doesNotContain("sent-by-a-guest").doesNotContain("HandshakeFailureException")
                .doesNotContain("Servlet.service()");
    }

    @Test
    void aHandshakeThatCanBeReadOpensTheSocket() throws Exception {
        assertThat(handshake("/ws", "Sec-WebSocket-Extensions: permessage-deflate")).startsWith("HTTP/1.1 101");
    }
}
