package se.eris.rrpg.remoterpg.service;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.service.TelegramMessages.Sent;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/** Messages from the sign-in bot, sent to a stand-in for Telegram's Bot API on this computer. */
class TelegramMessagesTests {

    /** A request the stand-in was sent: its path and body. */
    record Request(String path, String body) {
    }

    private final List<Request> requests = new CopyOnWriteArrayList<>();
    private HttpServer telegram;
    private int status = 200;

    @BeforeEach
    void startTelegram() throws IOException {
        telegram = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        telegram.createContext("/", exchange -> {
            requests.add(new Request(exchange.getRequestURI().getPath(),
                    new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
            byte[] answer = "{\"ok\":true}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, answer.length);
            try (OutputStream body = exchange.getResponseBody()) {
                body.write(answer);
            }
        });
        telegram.start();
    }

    @AfterEach
    void stopTelegram() {
        telegram.stop(0);
    }

    private String apiUrl() {
        return "http://localhost:" + telegram.getAddress().getPort();
    }

    @Test
    void sendsTheTextToTheChatAsTheBot() throws Exception {
        TelegramMessages messages = new TelegramMessages("123:secret", apiUrl());

        messages.send("4711", "Someone new: Åsa").get(10, TimeUnit.SECONDS);

        assertThat(messages.enabled()).isTrue();
        assertThat(requests).singleElement().satisfies(request -> {
            assertThat(request.path()).isEqualTo("/bot123:secret/sendMessage");
            assertThat(request.body()).contains("\"chat_id\":\"4711\"").contains("\"text\":\"Someone new: Åsa\"")
                    .contains("\"link_preview_options\":{\"is_disabled\":true}");
        });
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 403})
    void aMessageTelegramRefusesIsLoggedNotThrown_norSentAgain(int refusal) throws Exception {
        status = refusal;
        TelegramMessages messages = new TelegramMessages("123:secret", apiUrl());

        messages.send("4711", "Hello").get(10, TimeUnit.SECONDS);

        assertThat(requests).hasSize(1);
    }

    @ParameterizedTest
    @ValueSource(ints = {429, 500, 502})
    void oneTelegramCannotTakeNowIsSentAgain_untilItGivesUp(int refusal) throws Exception {
        status = refusal;
        List<Duration> waits = List.of(Duration.ofMillis(1), Duration.ofMillis(1));

        new TelegramMessages("123:secret", apiUrl(), waits, List.of()).send("4711", "Hello", () -> true)
                .get(10, TimeUnit.SECONDS);

        assertThat(requests).hasSize(3);
    }

    @Test
    void oneNoLongerWantedIsNotSentAgain() throws Exception {
        status = 500;
        List<Duration> waits = List.of(Duration.ofMillis(1), Duration.ofMillis(1));

        new TelegramMessages("123:secret", apiUrl(), waits, List.of())
                .send("4711", "Hello", () -> requests.size() < 2).get(10, TimeUnit.SECONDS);

        assertThat(requests).hasSize(2);
    }

    @Test
    void anUnreachableTelegramIsLoggedNotThrown() throws Exception {
        String gone = apiUrl();
        telegram.stop(0);
        TelegramMessages messages = new TelegramMessages("123:secret", gone, List.of(), List.of(Duration.ofMillis(1)));

        messages.send("4711", "Hello").get(30, TimeUnit.SECONDS);

        assertThat(requests).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "  ", "no-colon"})
    void withoutABotNothingIsSent(String token) throws Exception {
        TelegramMessages messages = new TelegramMessages(token, apiUrl());

        messages.send("4711", "Hello").get(10, TimeUnit.SECONDS);

        assertThat(messages.enabled()).isFalse();
        assertThat(requests).isEmpty();
    }

    @Test
    void noTokenAtAllIsNoBot() {
        assertThat(new TelegramMessages(null, apiUrl()).enabled()).isFalse();
    }

    /** It may have arrived: who is told that something began is then told that it is over. */
    @Test
    void oneTelegramDoesNotAnswerInTimeMayHaveArrived() throws Exception {
        try (ServerSocket silent = new ServerSocket(0, 5, InetAddress.getLoopbackAddress())) {
            TelegramMessages messages = new TelegramMessages("123:secret", "http://localhost:" + silent.getLocalPort(),
                    List.of(), List.of(), Duration.ofMillis(300));

            assertThat(messages.sendOnce("4711", "Hello").get(10, TimeUnit.SECONDS)).isEqualTo(Sent.NO_ANSWER);
        }
    }

    /** Reset is how a firewall ends it: other than closing it, an error of its own at the client. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void oneWhoseConnectionBreaksBeforeTheAnswerMayHaveArrived(boolean reset) throws Exception {
        assertThat(sentOnceOver("http", reset)).isEqualTo(Sent.NO_ANSWER);
    }

    /** Somebody between here and Telegram who does not have its certificate gets no message. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void oneWhoseConnectionBreaksBeforeItIsSecureWasNotSent(boolean reset) throws Exception {
        assertThat(sentOnceOver("https", reset)).isEqualTo(Sent.NOT_NOW);
    }

    /** What came of a message to a server that ends each connection when it has read what comes first. */
    private static Sent sentOnceOver(String scheme, boolean reset) throws Exception {
        try (ServerSocket breaking = new ServerSocket(0, 5, InetAddress.getLoopbackAddress())) {
            Thread.ofVirtual().start(() -> {
                while (!breaking.isClosed()) {
                    try (Socket connection = breaking.accept()) {
                        connection.setSoLinger(reset, 0);
                        connection.getInputStream().read(new byte[4096]);
                        Thread.sleep(100); // the rest of a request on its way
                    } catch (IOException | InterruptedException e) {
                        return;
                    }
                }
            });
            return new TelegramMessages("123:secret", scheme + "://localhost:" + breaking.getLocalPort())
                    .sendOnce("4711", "Hello").get(20, TimeUnit.SECONDS);
        }
    }

    @Test
    void oneToAServerThatNeverAnswersForASecureConnectionWasNotSent() throws Exception {
        try (ServerSocket silent = new ServerSocket(0, 5, InetAddress.getLoopbackAddress())) {
            TelegramMessages messages = new TelegramMessages("123:secret", "https://localhost:" + silent.getLocalPort(),
                    List.of(), List.of(), Duration.ofMillis(300));

            assertThat(messages.sendOnce("4711", "Hello").get(10, TimeUnit.SECONDS)).isEqualTo(Sent.NOT_NOW);
        }
    }

    /** For what would be wrong later: that the database is away, once it is back. */
    @ParameterizedTest
    @CsvSource({"200, TAKEN", "302, NOT_NOW", "400, REFUSED", "403, REFUSED",
            "407, NOT_NOW", "408, NOT_NOW", "451, NOT_NOW", "429, NOT_NOW", "500, NOT_NOW"})
    void oneSentOnceIsNotSentAgain_andWhatCameOfItIsTold(int answer, Sent expected) throws Exception {
        status = answer;
        TelegramMessages messages = new TelegramMessages("123:secret", apiUrl(), List.of(Duration.ofMillis(1)),
                List.of(Duration.ofMillis(1)));

        assertThat(messages.sendOnce("4711", "Hello").get(10, TimeUnit.SECONDS)).isEqualTo(expected);

        assertThat(requests).hasSize(1);
    }

    @Test
    void oneSentOnceWithoutTelegramOrABotIsToldNotThrown() throws Exception {
        String gone = apiUrl();
        telegram.stop(0);

        assertThat(new TelegramMessages("123:secret", gone).sendOnce("4711", "Hello").get(30, TimeUnit.SECONDS))
                .isEqualTo(Sent.NOT_NOW);
        assertThat(new TelegramMessages(" ", gone).sendOnce("4711", "Hello").get(10, TimeUnit.SECONDS))
                .isEqualTo(Sent.NO_BOT);
    }
}
