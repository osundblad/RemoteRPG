package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/** Emails, sent to a stand-in for a mail server on this computer. */
class MailMessagesTests {

    private static final String FROM = "RemoteRPG <noreply@example.com>";

    /** Everything the stand-in was sent, a line each. */
    private final List<String> lines = new CopyOnWriteArrayList<>();
    private ServerSocket server;
    private boolean refusing;

    @BeforeEach
    void startServer() throws IOException {
        server = new ServerSocket(0, 50, InetAddress.getLoopbackAddress());
        Thread.ofVirtual().start(() -> {
            while (!server.isClosed()) {
                try (Socket socket = server.accept()) {
                    talk(socket);
                } catch (IOException _) {
                    // the client went away, or the test is over
                }
            }
        });
    }

    @AfterEach
    void stopServer() throws IOException {
        server.close();
    }

    /** Speaks just enough of SMTP, and offers no encryption. */
    private void talk(Socket socket) throws IOException {
        BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
        PrintWriter out = new PrintWriter(socket.getOutputStream(), true, StandardCharsets.UTF_8);
        out.print("220 ready\r\n");
        out.flush();
        boolean text = false;
        for (String line = in.readLine(); line != null; line = in.readLine()) {
            lines.add(line);
            if (text && !line.equals(".")) {
                continue;
            }
            text = line.equals("DATA");
            out.print(text ? "354 go on\r\n" : refusing && line.startsWith("RCPT") ? "550 nobody here\r\n" : "250 ok\r\n");
            out.flush();
        }
    }

    private MailMessages messages(boolean encrypted) {
        return new MailMessages("localhost", server.getLocalPort(), "", "", FROM, encrypted);
    }

    @Test
    void sendsTheTextToTheAddress() throws Exception {
        MailMessages messages = messages(false);

        messages.send("ada@example.com", "A change", "Discord can now sign in.\nNot you?").get(20, TimeUnit.SECONDS);

        assertThat(messages.enabled()).isTrue();
        assertThat(lines).contains("MAIL FROM:<noreply@example.com>", "RCPT TO:<ada@example.com>",
                "From: RemoteRPG <noreply@example.com>", "To: ada@example.com", "Subject: A change",
                "Auto-Submitted: auto-generated", "Discord can now sign in.", "Not you?");
    }

    /** A password, or an email, never goes over a connection that is not encrypted. */
    @Test
    void sendsNothingToAServerThatOffersNoEncryption() throws Exception {
        messages(true).send("ada@example.com", "A change", "Text").get(20, TimeUnit.SECONDS);

        assertThat(lines).isNotEmpty().noneMatch(line -> line.startsWith("MAIL") || line.startsWith("RCPT"));
    }

    @ParameterizedTest
    @CsvSource({"ada@example.com", "'ada@example.com, eve@example.com'", "not an address"})
    void anEmailThatCannotBeSentIsLoggedNotThrown(String to) throws Exception {
        refusing = true;

        messages(false).send(to, "A change", "Text").get(20, TimeUnit.SECONDS);

        assertThat(lines).doesNotContain("DATA").noneMatch(line -> line.contains("eve@"));
    }

    @ParameterizedTest
    @CsvSource({"'', RemoteRPG <noreply@example.com>", "localhost, ''", "localhost, RemoteRPG <no address"})
    void sendsNothingWithoutAServerAndAnAddressToSendFrom(String host, String from) throws Exception {
        MailMessages messages = new MailMessages(host, server.getLocalPort(), "", "", from);

        messages.send("ada@example.com", "A change", "Text").get(20, TimeUnit.SECONDS);

        assertThat(messages.enabled()).isFalse();
        assertThat(lines).isEmpty();
    }
}
