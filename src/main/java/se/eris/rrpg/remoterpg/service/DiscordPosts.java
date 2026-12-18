package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.DiscordWebhook;
import se.eris.rrpg.remoterpg.repository.DiscordLinkRepository;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;

/**
 * Posts the campaigns' messages to their Discord channels, one campaign's in the order they were given, each on a
 * virtual thread so a slow or unreachable Discord holds up nobody, and writes on the campaign's link how it went (see
 * {@link DiscordLinkRepository}).
 * <p>
 * A message waits as long as Discord asks when too many come too fast, and is tried again a little later while Discord
 * does not answer, until its patience runs out ({@link Patience}): then it is dropped and the failure noted. A webhook
 * Discord says is gone stops the campaign's posting until its GM connects one again, which its GMs are told of
 * ({@link DiscordChanged}). A message whose channel was disconnected or changed on its way is dropped.
 */
@Service
public class DiscordPosts {

    private static final Logger log = LoggerFactory.getLogger(DiscordPosts.class);

    /** How long a message is tried for. */
    public enum Patience {
        /** One the GM waits for (a test message, the session's start): a few seconds, then the GM is told. */
        NOW(Duration.ofSeconds(15)),
        /** One posted by itself (a handout, a turn): a few minutes, as Discord may be down for a while. */
        LATER(Duration.ofMinutes(5));

        private final Duration duration;

        Patience(Duration duration) {
            this.duration = duration;
        }
    }

    /** How a message went. {@code why} says why it was not posted, for the GM; null when it was. */
    public record Outcome(boolean posted, String why) {

        static final Outcome POSTED = new Outcome(true, null);
    }

    /** Waits between tries; the tests' does not. */
    interface Pauses {
        void pause(Duration duration) throws InterruptedException;
    }

    static final String NO_ANSWER = "Discord didn't answer.";
    static final String GONE = "The webhook was deleted in Discord.";
    static final String NOT_CONNECTED = "No Discord channel is connected.";
    /** How long to wait after each try Discord did not answer: the last again after that. */
    static final List<Duration> RETRIES = List.of(Duration.ofSeconds(5), Duration.ofSeconds(15),
            Duration.ofSeconds(30), Duration.ofSeconds(60));

    private final DiscordClient client;
    private final DiscordLinkRepository links;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    private final Pauses pauses;
    private final Executor executor;
    /** Each campaign's last message given, which the next waits for, while one is on its way. */
    private final Map<UUID, CompletableFuture<?>> lastOf = new ConcurrentHashMap<>();

    @Autowired
    public DiscordPosts(DiscordClient client, DiscordLinkRepository links, ApplicationEventPublisher events) {
        this(client, links, events, Clock.systemUTC(), duration -> Thread.sleep(duration),
                command -> Thread.ofVirtual().name("discord-post").start(command));
    }

    DiscordPosts(DiscordClient client, DiscordLinkRepository links, ApplicationEventPublisher events, Clock clock,
                 Pauses pauses, Executor executor) {
        this.client = client;
        this.links = links;
        this.events = events;
        this.clock = clock;
        this.pauses = pauses;
        this.executor = executor;
    }

    /**
     * Posts the message to the webhook for the campaign, after the campaign's messages given before it. The future
     * completes with how it went, never exceptionally.
     */
    public CompletableFuture<Outcome> post(UUID sessionId, DiscordWebhook webhook, DiscordClient.Message message,
                                           Patience patience) {
        Instant until = clock.instant().plus(patience.duration);
        CompletableFuture<Outcome> done;
        synchronized (lastOf) {
            CompletableFuture<?> last = lastOf.getOrDefault(sessionId, CompletableFuture.completedFuture(null));
            done = last.handleAsync((_, _) -> send(sessionId, webhook, message, until), executor);
            lastOf.put(sessionId, done);
        }
        CompletableFuture<Outcome> posted = done;
        done.whenComplete((_, _) -> lastOf.remove(sessionId, posted));
        return done;
    }

    private Outcome send(UUID sessionId, DiscordWebhook webhook, DiscordClient.Message message, Instant until) {
        try {
            for (int tried = 0; ; tried++) {
                if (!isCurrent(sessionId, webhook)) {
                    return new Outcome(false, NOT_CONNECTED);
                }
                DiscordClient.Answer answer = client.post(webhook, message);
                switch (answer) {
                    case DiscordClient.Taken _ -> {
                        links.posted(sessionId, webhook.id(), webhook.token(), now());
                        return Outcome.POSTED;
                    }
                    case DiscordClient.Gone _ -> {
                        if (links.stopped(sessionId, webhook.id(), webhook.token(), now(), GONE) > 0) {
                            log.info("Discord says the webhook of campaign {} is gone: posting stopped", sessionId);
                            events.publishEvent(new DiscordChanged(sessionId));
                        }
                        return new Outcome(false, GONE);
                    }
                    case DiscordClient.Refused refused -> {
                        return failed(sessionId, webhook, refused.why());
                    }
                    case DiscordClient.Wait wait -> {
                        if (!waited(wait.after(), until)) {
                            return failed(sessionId, webhook, NO_ANSWER);
                        }
                    }
                    case DiscordClient.NoAnswer _ -> {
                        if (!waited(RETRIES.get(Math.min(tried, RETRIES.size() - 1)), until)) {
                            return failed(sessionId, webhook, NO_ANSWER);
                        }
                    }
                }
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return new Outcome(false, NO_ANSWER);
        } catch (RuntimeException e) {
            log.warn("Could not post for campaign {} to Discord: {}", sessionId, e.getClass().getSimpleName());
            return new Outcome(false, NO_ANSWER);
        }
    }

    /** Waits this long, unless that would go past {@code until}: then false at once. */
    private boolean waited(Duration duration, Instant until) throws InterruptedException {
        if (clock.instant().plus(duration).isAfter(until)) {
            return false;
        }
        pauses.pause(duration);
        return true;
    }

    private @NonNull Outcome failed(UUID sessionId, DiscordWebhook webhook, String why) {
        links.failed(sessionId, webhook.id(), webhook.token(), now(), why);
        return new Outcome(false, why);
    }

    /** Whether the webhook is still the campaign's, and takes messages. */
    private boolean isCurrent(UUID sessionId, DiscordWebhook webhook) {
        return links.findById(sessionId)
                .filter(link -> link.getStoppedAt() == null && link.webhook().equals(webhook))
                .isPresent();
    }

    /** Now, as the database keeps it, so the GM's client sees the same time before and after a reload. */
    private @NonNull Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
