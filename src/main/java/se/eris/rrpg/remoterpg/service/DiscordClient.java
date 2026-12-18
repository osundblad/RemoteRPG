package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriBuilder;
import se.eris.rrpg.remoterpg.domain.DiscordWebhook;

import java.net.URI;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Talks to Discord's API about a channel webhook: looks it up (which posts nothing) and posts messages to it. Always
 * at Discord's own address ({@code rrpg.discord.api-url}, which the tests point elsewhere), whatever host the GM's link
 * named. What Discord answered comes back as an {@link Answer}, never as an exception; the webhook's token is never
 * logged, nor the exceptions, whose messages may hold the address with the token in it.
 */
@Component
public class DiscordClient {

    private static final Logger log = LoggerFactory.getLogger(DiscordClient.class);
    /** How long connecting to Discord, and its answer, may take. */
    static final Duration TIMEOUT = Duration.ofSeconds(10);
    /** The most characters of a message Discord takes. */
    static final int MAX_CONTENT = 2000;
    /** Discord's flag for a message without the previews of its links. */
    private static final int SUPPRESS_EMBEDS = 1 << 2;

    /** Discord's codes for a webhook that is no more: unknown, or its token wrong (deleted and made anew). */
    private static final List<Integer> GONE_CODES = List.of(10015, 50027);
    private static final int UNKNOWN_CHANNEL = 10003;
    private static final int MISSING_PERMISSIONS = 50013;
    private static final int FORUM_WANTS_THREAD = 220001;

    private final RestClient client;

    @Autowired
    public DiscordClient(@Value("${rrpg.discord.api-url:https://discord.com/api/v10}") String apiUrl) {
        JdkClientHttpRequestFactory requests = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(TIMEOUT).build());
        requests.setReadTimeout(TIMEOUT);
        this.client = RestClient.builder().baseUrl(apiUrl).requestFactory(requests).build();
    }

    /** What Discord answered. */
    public sealed interface Answer {
    }

    /** Taken: the webhook is there (with its name in Discord, when looked up), or the message was posted. */
    public record Taken(String webhookName) implements Answer {
    }

    /** The webhook is no more: deleted in Discord, or the link is not one Discord knows. */
    public record Gone() implements Answer {
    }

    /** Discord asks to wait this long before the next message (too many too fast). */
    public record Wait(Duration after) implements Answer {
    }

    /** Discord refused the message for a reason the GM can do something about, said for them. */
    public record Refused(String why) implements Answer {
    }

    /** Discord did not answer, or failed: it may take the message later. */
    public record NoAnswer() implements Answer {
    }

    /** A message: its text, the name it is posted under (null: the webhook's own), and the users it may mention. */
    public record Message(String content, String username, String avatarUrl, List<String> mentions) {

        public Message {
            content = content.length() > MAX_CONTENT ? content.substring(0, MAX_CONTENT - 1) + "…" : content;
            mentions = mentions == null ? List.of() : List.copyOf(mentions);
        }
    }

    /** Looks the webhook up, posting nothing: {@link Taken} with its name when Discord knows it. */
    public Answer lookUp(DiscordWebhook webhook) {
        try {
            return client.get()
                    .uri(builder -> uri(builder, webhook, false))
                    .exchange((_, response) -> {
                        if (response.getStatusCode().is2xxSuccessful()) {
                            Map<?, ?> body = response.bodyTo(Map.class);
                            Object name = body == null ? null : body.get("name");
                            return new Taken(name instanceof String text && !text.isBlank() ? text : "Webhook");
                        }
                        return refusal(response.getStatusCode(), errorOf(response));
                    });
        } catch (RuntimeException e) {
            log.warn("Could not look up Discord webhook {}: {}", webhook.id(), e.getClass().getSimpleName());
            return new NoAnswer();
        }
    }

    /** Posts the message to the webhook (in its thread, when it has one). */
    public Answer post(DiscordWebhook webhook, Message message) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("content", message.content());
        if (message.username() != null) {
            body.put("username", message.username());
        }
        if (message.avatarUrl() != null) {
            body.put("avatar_url", message.avatarUrl());
        }
        // Only the users the message names on purpose: never @everyone, @here or a role, whatever a name says.
        body.put("allowed_mentions", Map.of("parse", List.of(), "users", message.mentions()));
        body.put("flags", SUPPRESS_EMBEDS);
        try {
            return client.post()
                    .uri(builder -> uri(builder, webhook, true))
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .exchange((_, response) -> response.getStatusCode().is2xxSuccessful()
                            ? new Taken(null)
                            : refusal(response.getStatusCode(), errorOf(response)));
        } catch (RuntimeException e) {
            log.warn("Could not post to Discord webhook {}: {}", webhook.id(), e.getClass().getSimpleName());
            return new NoAnswer();
        }
    }

    private static @NonNull URI uri(UriBuilder builder, DiscordWebhook webhook, boolean inThread) {
        builder.path("/webhooks/{id}/{token}");
        if (inThread && webhook.threadId() != null) {
            builder.queryParam("thread_id", webhook.threadId());
        }
        return builder.build(webhook.id(), webhook.token());
    }

    /** What Discord said of an error: its code and how long to wait, when it said; never null. */
    record Error(Integer code, Double retryAfter) {
    }

    private static @NonNull Error errorOf(RestClient.RequestHeadersSpec.ConvertibleClientHttpResponse response) {
        try {
            Map<?, ?> body = response.bodyTo(Map.class);
            Integer code = body != null && body.get("code") instanceof Number number ? number.intValue() : null;
            Double retryAfter = body != null && body.get("retry_after") instanceof Number number
                    ? number.doubleValue() : null;
            if (retryAfter == null) {
                String header = response.getHeaders().getFirst("Retry-After");
                retryAfter = header == null ? null : Double.valueOf(header.strip());
            }
            return new Error(code, retryAfter);
        } catch (RuntimeException e) {
            return new Error(null, null);
        }
    }

    /** The answer for an error Discord gave. */
    static @NonNull Answer refusal(HttpStatusCode status, Error error) {
        Integer code = error.code();
        if (status.value() == 429) {
            double seconds = error.retryAfter() == null ? 1 : Math.clamp(error.retryAfter(), 0, 3600);
            return new Wait(Duration.ofMillis((long) Math.ceil(seconds * 1000)));
        }
        if (status.is5xxServerError()) {
            return new NoAnswer();
        }
        if (status.value() == 401 || (code != null && GONE_CODES.contains(code))
                || (status.value() == 404 && code == null)) {
            return new Gone();
        }
        if (code != null && code == FORUM_WANTS_THREAD) {
            return new Refused("The channel is a forum, where Discord wants a thread: make the webhook in a text "
                    + "channel.");
        }
        if (code != null && code == UNKNOWN_CHANNEL) {
            return new Refused("Discord doesn't know the thread the link names.");
        }
        if (status.value() == 403 || (code != null && code == MISSING_PERMISSIONS)) {
            return new Refused("Discord says the webhook may not post in its channel.");
        }
        return new Refused("Discord refused the message (" + status.value() + (code == null ? "" : ", code " + code)
                + ").");
    }
}
