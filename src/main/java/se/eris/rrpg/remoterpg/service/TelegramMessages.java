package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import tools.jackson.databind.json.JsonMapper;

import javax.net.ssl.SSLHandshakeException;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;

/**
 * Sends messages from the sign-in bot ({@code rrpg.auth.telegram.bot-token}, see TelegramLogin) through Telegram's Bot
 * API. The bot may write to everyone who signed in with Telegram, as the sign-in asks them for that; a chat id is such
 * a user's Telegram id. Without a bot nothing is sent.
 * <p>
 * A message is sent on a virtual thread of its own, so a slow or unreachable Telegram holds up nobody, and a failure
 * (say, a user who has blocked the bot) is logged, never thrown. One that Telegram could not take just then is sent
 * once more later ({@link Attempts}), but for one that would be wrong by then ({@link #sendOnce}).
 */
@Slf4j
@Component
public class TelegramMessages {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    /**
     * The answers in the 400s that are no refusal: Telegram's that it is asked too often, and those of a proxy between
     * here and Telegram.
     */
    private static final Set<Integer> NO_REFUSALS = Set.of(407, 408, 429, 451);

    /** How long connecting to Telegram, and its answer, may take. */
    static final Duration TIMEOUT = Duration.ofSeconds(10);

    /** What became of a message sent once. */
    public enum Sent {
        TAKEN,
        /** Telegram refuses it, and would again: the user has blocked the bot, say. */
        REFUSED,
        /** Telegram could not be reached, or cannot take it now: it may later. */
        NOT_NOW,
        /** Telegram was reached, but its answer did not come: the message may have arrived. */
        NO_ANSWER,
        /** There is no bot to send it. */
        NO_BOT
    }

    private final String botToken;
    private final RestClient client;
    private final List<Duration> waits;
    private final List<Duration> soon;

    @Autowired
    public TelegramMessages(@Value("${rrpg.auth.telegram.bot-token:}") String botToken,
                            @Value("${rrpg.auth.telegram.api-url:https://api.telegram.org}") String apiUrl) {
        this(botToken, apiUrl, Attempts.WAITS, Attempts.SOON);
    }

    TelegramMessages(String botToken, String apiUrl, List<Duration> waits, List<Duration> soon) {
        this(botToken, apiUrl, waits, soon, TIMEOUT);
    }

    /** With the waits between the attempts: {@code waits} for a message that may come late, {@code soon} for others. */
    TelegramMessages(String botToken, String apiUrl, List<Duration> waits, List<Duration> soon, Duration timeout) {
        this.waits = waits;
        this.soon = soon;
        this.botToken = botToken == null ? "" : botToken.trim();
        JdkClientHttpRequestFactory requests = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(timeout).build());
        requests.setReadTimeout(timeout);
        this.client = RestClient.builder().baseUrl(apiUrl).requestFactory(requests).build();
    }

    /** Whether a bot is configured, so messages are sent. */
    public boolean enabled() {
        return botToken.contains(":");
    }

    /**
     * Sends the text to the chat, in the background; done at once when no bot is configured. The future completes
     * normally whether or not Telegram took the message. One it cannot take now is tried again for a few minutes.
     */
    public CompletableFuture<Void> send(String chatId, String text) {
        return send(chatId, text, () -> true, soon);
    }

    /**
     * As {@link #send(String, String)}, but tried again for a day, as long as {@code wanted} (asked before each
     * attempt, on another thread) says that it is still to be sent.
     */
    public CompletableFuture<Void> send(String chatId, String text, BooleanSupplier wanted) {
        return send(chatId, text, wanted, waits);
    }

    private CompletableFuture<Void> send(String chatId, String text, BooleanSupplier wanted, List<Duration> between) {
        if (!enabled()) {
            return CompletableFuture.completedFuture(null);
        }
        return CompletableFuture.runAsync(
                () -> Attempts.make(() -> {
                    Sent sent = post(chatId, text);
                    return sent != Sent.NOT_NOW && sent != Sent.NO_ANSWER;
                }, wanted, between),
                TelegramMessages::inBackground);
    }

    /** Sends the text to the chat once only, in the background. The future completes normally, with what came of it. */
    public CompletableFuture<Sent> sendOnce(String chatId, String text) {
        if (!enabled()) {
            return CompletableFuture.completedFuture(Sent.NO_BOT);
        }
        return CompletableFuture.supplyAsync(() -> post(chatId, text), TelegramMessages::inBackground);
    }

    private static void inBackground(Runnable work) {
        Thread.ofVirtual().name("telegram-message").start(work);
    }

    private Sent post(String chatId, String text) {
        // Without a picture and a text of a page an address in it leads to
        byte[] message = JSON.writeValueAsBytes(Map.of("chat_id", chatId, "text", text,
                "link_preview_options", Map.of("is_disabled", true)));
        AtomicBoolean leaving = new AtomicBoolean();
        try {
            HttpStatusCode answer = client.post()
                    .uri("/bot{token}/sendMessage", botToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .contentLength(message.length)
                    .body(out -> {
                        leaving.set(true);
                        out.write(message);
                    })
                    .retrieve()
                    .toBodilessEntity().getStatusCode();
            if (!answer.is2xxSuccessful()) { // somebody between here and Telegram sends the request elsewhere
                log.warn("Telegram was not reached with the message to chat {}: {}", chatId, answer);
                return Sent.NOT_NOW;
            }
            return Sent.TAKEN;
        } catch (RestClientResponseException e) {
            log.warn("Telegram did not take the message to chat {}: {}", chatId, e.getStatusCode());
            return e.getStatusCode().is4xxClientError()
                    && !NO_REFUSALS.contains(e.getStatusCode().value()) ? Sent.REFUSED : Sent.NOT_NOW;
        } catch (RuntimeException e) {
            // Not the exception itself: its message may hold the address, with the bot's token in it.
            log.warn("Could not send a Telegram message to chat {}: {}", chatId, e.getClass().getSimpleName());
            // The client asks for the message once it is connected, but also when the handshake for it just failed.
            return leaving.get() && !(e.getCause() instanceof SSLHandshakeException) ? Sent.NO_ANSWER : Sent.NOT_NOW;
        }
    }
}
