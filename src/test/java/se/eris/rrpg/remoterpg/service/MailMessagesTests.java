package se.eris.rrpg.remoterpg.service;

import jakarta.mail.MessagingException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailSendException;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/** Emails, sent to a stand-in for a mail server on this computer. */
@ExtendWith(OutputCaptureExtension.class)
class MailMessagesTests {

    private static final String FROM = "RemoteRPG <noreply@example.com>";

    /** Everything the stand-in was sent, a line each. */
    private final List<String> lines = new CopyOnWriteArrayList<>();
    private ServerSocket server;
    private volatile boolean refusing;
    private volatile boolean dripping;
    private volatile boolean silentAtTheEnd;
    private volatile boolean hangingUp;
    /** Whether it takes no connection after the first. */
    private volatile boolean goneAfterTheFirst;
    private final AtomicInteger connections = new AtomicInteger();
    /** Counted down each time a client has closed its connection to the dripping server. */
    private final CountDownLatch hungUp = new CountDownLatch(2);

    @BeforeEach
    void startServer() throws IOException {
        server = new ServerSocket(0, 50, InetAddress.getLoopbackAddress());
        Thread.ofVirtual().start(() -> {
            while (!server.isClosed()) {
                try (Socket socket = server.accept()) {
                    if (connections.incrementAndGet() > 1 && goneAfterTheFirst || hangingUp) {
                        continue;
                    }
                    if (dripping) {
                        drip(socket);
                    } else {
                        talk(socket);
                    }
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

    /** Answers with a character now and then, and never ends the line. */
    private void drip(Socket socket) throws IOException {
        try {
            for (OutputStream out = socket.getOutputStream(); ; out.write('2')) {
                out.flush();
                Thread.sleep(50);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            hungUp.countDown();
        }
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
            if (silentAtTheEnd && line.equals("QUIT")) {
                continue;
            }
            if (text && !line.equals(".")) {
                continue;
            }
            text = line.equals("DATA");
            boolean refused = refusing && line.startsWith("RCPT");
            out.print(text ? "354 go on\r\n" : refused ? "550 nobody here\r\n" : "250 ok\r\n");
            out.flush();
        }
    }

    /** Somebody approved, here for long. */
    private static MailMessages.About about() {
        return new MailMessages.About(UUID.randomUUID(), true, Instant.EPOCH, true, true, false);
    }

    private MailMessages messages(boolean encrypted) {
        return messages(encrypted, 100);
    }

    private MailMessages messages(boolean encrypted, int mostADay) {
        return messages(encrypted, new MailLimit(mostADay, Clock.systemUTC()));
    }

    private MailMessages messages(boolean encrypted, MailLimit limit) {
        return new MailMessages("localhost", server.getLocalPort(), "", "", FROM, encrypted,
                List.of(Duration.ofMillis(1)), Duration.ofSeconds(2), limit);
    }

    @Test
    void sendsTheTextToTheAddress() throws Exception {
        MailMessages messages = messages(false);

        messages.send("ada@example.com", "A change", "Discord can now sign in.\nNot you?", about(), () -> true)
                .get(20, TimeUnit.SECONDS);

        assertThat(messages.enabled()).isTrue();
        assertThat(lines).contains("MAIL FROM:<noreply@example.com>", "RCPT TO:<ada@example.com>",
                "From: RemoteRPG <noreply@example.com>", "To: ada@example.com", "Subject: A change",
                "Auto-Submitted: auto-generated", "Discord can now sign in.", "Not you?");
    }

    /** A password, or an email, never goes over a connection that is not encrypted. */
    @Test
    void sendsNothingToAServerThatOffersNoEncryption() throws Exception {
        messages(true).send("ada@example.com", "A change", "Text", about(), () -> true).get(20, TimeUnit.SECONDS);

        assertThat(lines).isNotEmpty().noneMatch(line -> line.startsWith("MAIL") || line.startsWith("RCPT"));
    }

    @ParameterizedTest
    @CsvSource({"ada@example.com", "'ada@example.com, eve@example.com'", "not an address",
            "'g:ada@example.com,eve@example.com;'", "Eve <eve@example.com>",
            "\u0161eve@example.com", "ada@\u0165xample.com"})
    void anEmailThatCannotBeSentIsLoggedNotThrown(String to) throws Exception {
        refusing = true;

        messages(false).send(to, "A change", "Text", about(), () -> true).get(20, TimeUnit.SECONDS);

        assertThat(lines).doesNotContain("DATA").noneMatch(line -> line.contains("eve@"))
                .filteredOn(line -> line.startsWith("RCPT")).allMatch("RCPT TO:<ada@example.com>"::equals)
                .hasSize(to.equals("ada@example.com") ? 2 : 0);
    }

    /** Each answer may take its time, but not all of them together: no server holds a connection for good. */
    @Test
    void aServerThatAnswersWithoutEndIsGivenUpOn() throws Exception {
        dripping = true;

        messages(false).send("ada@example.com", "A change", "Text", about(), () -> true).get(20, TimeUnit.SECONDS);

        assertThat(hungUp.await(10, TimeUnit.SECONDS)).as("both attempts closed their connection").isTrue();
    }

    @Test
    void oneTheServerTookIsSentOnce_whateverItSaysToTheGoodbye() throws Exception {
        silentAtTheEnd = true;

        messages(false).send("ada@example.com", "A change", "Text", about(), () -> true).get(20, TimeUnit.SECONDS);

        assertThat(lines.stream().filter("DATA"::equals)).hasSize(1);
    }

    /** One past the day's limit is as one the server does not take: it waits for the next attempt. */
    @Test
    void onlySoManyAreSentInADay() throws Exception {
        MailMessages messages = messages(false, 4);

        for (String to : List.of("ada@example.com", "bob@example.com", "cecilia@example.com")) {
            messages.send(to, "A change", "Text", about(), () -> true).get(20, TimeUnit.SECONDS);
        }

        assertThat(lines.stream().filter(line -> line.startsWith("RCPT")))
                .containsExactly("RCPT TO:<ada@example.com>", "RCPT TO:<bob@example.com>");
    }

    /** So the last place goes to the first of them, not to the one whose thread happens to be the fastest. */
    @Test
    void emailsHaveTheirPlacesInTheOrderTheyAreSent() throws Exception {
        CountDownLatch mayStart = new CountDownLatch(1);
        MailMessages messages = messages(false, 1);

        CompletableFuture<Void> first = messages.send("ada@example.com", "A change", "Text", about(), () -> {
            try {
                return mayStart.await(20, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        });
        messages.send("bob@example.com", "A change", "Text", about(), () -> true).get(20, TimeUnit.SECONDS);
        mayStart.countDown();
        first.get(20, TimeUnit.SECONDS);

        assertThat(lines.stream().filter(line -> line.startsWith("RCPT")))
                .containsExactly("RCPT TO:<ada@example.com>");
    }

    @Test
    void oneThatCannotBeWrittenLeavesItsPlace() throws Exception {
        MailLimit limit = new MailLimit(1, Clock.systemUTC());

        messages(false, limit).send("not an address", "A change", "Text", about(), () -> true)
                .get(20, TimeUnit.SECONDS);

        assertThat(limit.take(new MailLimit.Email("ada@example.com", about()))).isTrue();
    }

    @Test
    void oneNoLongerWantedLeavesItsPlace() throws Exception {
        MailLimit limit = new MailLimit(1, Clock.systemUTC());

        messages(false, limit).send("ada@example.com", "A change", "Text", about(), () -> false)
                .get(20, TimeUnit.SECONDS);

        assertThat(limit.take(new MailLimit.Email("bob@example.com", about()))).isTrue();
    }

    @Test
    void oneThatWasSentKeepsItsPlace() throws Exception {
        MailLimit limit = new MailLimit(1, Clock.systemUTC());

        messages(false, limit).send("ada@example.com", "A change", "Text", about(), () -> true)
                .get(20, TimeUnit.SECONDS);

        assertThat(limit.take(new MailLimit.Email("bob@example.com", about()))).isFalse();
    }

    /** One the server refused may have counted there; one that never got to it has not, and leaves room for another. */
    @ParameterizedTest
    @CsvSource({"true, 2", "false, 4"})
    void aRefusedOneCounts_butNotOneThatNeverReachedTheServer(boolean reached, int attempts) throws Exception {
        refusing = reached;
        hangingUp = !reached;
        MailMessages messages = messages(false, 1);

        for (String to : List.of("ada@example.com", "bob@example.com")) {
            messages.send(to, "A change", "Text", about(), () -> true).get(20, TimeUnit.SECONDS);
        }

        assertThat(connections).as("two attempts for each that there is room for").hasValue(attempts);
    }

    /** The first attempt may have counted there, so one that cannot connect after it frees no place. */
    @Test
    void aRefusedOneStillCountsWhenTheServerIsGoneAtTheNextAttempt() throws Exception {
        refusing = true;
        goneAfterTheFirst = true;
        MailMessages messages = messages(false, 1);

        for (String to : List.of("ada@example.com", "bob@example.com")) {
            messages.send(to, "A change", "Text", about(), () -> true).get(20, TimeUnit.SECONDS);
        }

        assertThat(connections).as("two attempts for the first, no room for the second").hasValue(2);
    }

    /** The mail library fails alike when the connection cannot be made and when the goodbye after a refusal fails. */
    @Test
    void aGoodbyeThatFailsAfterARefusalIsNoFailedConnection() {
        MessagingException connection = new MessagingException("no connection");
        MessagingException refusal = new MessagingException("refused");
        Object message = new Object();

        assertThat(MailMessages.neverConnected(
                new MailSendException("failed", connection, Map.of(message, connection)))).isTrue();
        assertThat(MailMessages.neverConnected(
                new MailSendException("failed", connection, Map.of(message, refusal)))).isFalse();
        assertThat(MailMessages.neverConnected(new MailSendException(Map.of(message, refusal)))).isFalse();
        assertThat(MailMessages.neverConnected(new MailAuthenticationException("wrong password"))).isTrue();
    }

    /** One that is not wanted any more is not given up. */
    @ParameterizedTest
    @CsvSource({"true, 1", "false, 0"})
    void oneThatIsGivenUpIsLogged(boolean wanted, int warnings, CapturedOutput output) throws Exception {
        messages(false, 0).send("ada@example.com", "A change", "Text", about(), () -> wanted).get(20, TimeUnit.SECONDS);

        assertThat(output.getOut().split("An email is given up", -1)).hasSize(warnings + 1);
        assertThat(output.getOut()).doesNotContain("ada@example.com");
    }

    @Test
    void oneNoLongerWantedIsNotSent() throws Exception {
        messages(false).send("ada@example.com", "A change", "Text", about(), () -> false).get(20, TimeUnit.SECONDS);

        assertThat(lines).isEmpty();
    }

    @Test
    void oneTheServerDoesNotTakeIsSentAgain() throws Exception {
        refusing = true;

        messages(false).send("ada@example.com", "A change", "Text", about(), () -> true).get(20, TimeUnit.SECONDS);

        assertThat(lines.stream().filter("RCPT TO:<ada@example.com>"::equals)).hasSize(2);
    }

    @ParameterizedTest
    @CsvSource({"'', RemoteRPG <noreply@example.com>", "localhost, ''", "localhost, RemoteRPG <no address"})
    void sendsNothingWithoutAServerAndAnAddressToSendFrom(String host, String from) throws Exception {
        MailMessages messages = new MailMessages(host, server.getLocalPort(), "", "", from, 200);

        messages.send("ada@example.com", "A change", "Text", about(), () -> true).get(20, TimeUnit.SECONDS);

        assertThat(messages.enabled()).isFalse();
        assertThat(lines).isEmpty();
    }
}
