package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.function.BooleanSupplier;

/**
 * Sends messages from the sign-in bot ({@code rrpg.auth.telegram.bot-token}, see TelegramLogin) through Telegram's Bot
 * API. The bot may write to everyone who signed in with Telegram, as the sign-in asks them for that; a chat id is such
 * a user's Telegram id. Without a bot nothing is sent.
 * <p>
 * A message is sent on a virtual thread of its own, so a slow or unreachable Telegram holds up nobody, and a failure
 * (say, a user who has blocked the bot) is logged, never thrown. One that Telegram could not take just then is sent
 * once more later ({@link Attempts}).
 */
@Slf4j
@Component
public class TelegramMessages {

    /** How long connecting to Telegram, and its answer, may take. */
    static final Duration TIMEOUT = Duration.ofSeconds(10);

    private final String botToken;
    private final RestClient client;
    private final List<Duration> waits;
    private final List<Duration> soon;

    @Autowired
    public TelegramMessages(@Value("${rrpg.auth.telegram.bot-token:}") String botToken,
                            @Value("${rrpg.auth.telegram.api-url:https://api.telegram.org}") String apiUrl) {
        this(botToken, apiUrl, Attempts.WAITS, Attempts.SOON);
    }

    /** With the waits between the attempts: {@code waits} for a message that may come late, {@code soon} for others. */
    TelegramMessages(String botToken, String apiUrl, List<Duration> waits, List<Duration> soon) {
        this.waits = waits;
        this.soon = soon;
        this.botToken = botToken == null ? "" : botToken.trim();
        JdkClientHttpRequestFactory requests = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(TIMEOUT).build());
        requests.setReadTimeout(TIMEOUT);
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
        return CompletableFuture.runAsync(() -> Attempts.make(() -> post(chatId, text), wanted, between),
                command -> Thread.ofVirtual()
                .name("telegram-message")
                .start(command));
    }

    /** Returns whether there is no more to do: Telegram took the message, or never will. */
    private boolean post(String chatId, String text) {
        try {
            client.post()
                    .uri("/bot{token}/sendMessage", botToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("chat_id", chatId, "text", text))
                    .retrieve()
                    .toBodilessEntity();
            return true;
        } catch (RestClientResponseException e) {
            log.warn("Telegram did not take the message to chat {}: {}", chatId, e.getStatusCode());
            return e.getStatusCode().is4xxClientError()
                    && e.getStatusCode().value() != HttpStatus.TOO_MANY_REQUESTS.value();
        } catch (RuntimeException e) {
            // Not the exception itself: its message may hold the address, with the bot's token in it.
            log.warn("Could not send a Telegram message to chat {}: {}", chatId, e.getClass().getSimpleName());
            return false;
        }
    }
}
