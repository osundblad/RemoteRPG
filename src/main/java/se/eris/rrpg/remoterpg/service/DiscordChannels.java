package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.DiscordLink;
import se.eris.rrpg.remoterpg.domain.DiscordWebhook;
import se.eris.rrpg.remoterpg.repository.DiscordLinkRepository;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * The campaigns' Discord channels as play asks about them: whether a campaign has one that takes messages, and its
 * webhook, kept in memory once read (that it has none too), so that a turn or a handout of a campaign asks the
 * database nothing. What a post leaves in the campaign's row (when the last was posted, or failed and why) is sent
 * with the campaign's next save. Whoever changes a campaign's row says so ({@link #changed}).
 */
@Component
class DiscordChannels {

    /**
     * The campaign's row as it was when a message was posted: another webhook connected since has its own. Without the
     * webhook's token, as what waits may end up in a file (see {@code DelayedWrites}).
     */
    private static final String ROW = " where session_id = ? and webhook_id = ? and connected_at <= ?";

    private final DiscordLinkRepository links;
    private final PlayState state;
    private final ConcurrentMap<UUID, Optional<DiscordWebhook>> taking = new ConcurrentHashMap<>();

    DiscordChannels(DiscordLinkRepository links, PlayState state) {
        this.links = links;
        this.state = state;
    }

    /** The webhook of the campaign's channel, when it has one that takes messages. */
    Optional<DiscordWebhook> takingMessages(UUID sessionId) {
        return taking.computeIfAbsent(sessionId, id -> links.findById(id)
                .filter(link -> link.getStoppedAt() == null)
                .map(DiscordLink::webhook));
    }

    /**
     * The campaign's row changed, or went: it is read again when next asked about, once the change is committed (so
     * that nobody keeps the row as it was before). Told too when the change failed: it may have been made all the same.
     */
    void changed(UUID sessionId) {
        state.afterCommit(() -> taking.remove(sessionId));
    }

    /** A deleted campaign, whose row went with it. */
    void forget(UUID sessionId) {
        taking.remove(sessionId);
    }

    /** The campaign's row as the database has it, with what the latest posts left in it. */
    Optional<DiscordLink> read(UUID sessionId) {
        state.sendLogs(sessionId);
        return links.findById(sessionId);
    }

    /** A message was posted to the campaign's webhook at the time. */
    void posted(UUID sessionId, DiscordWebhook webhook, Instant at) {
        state.later(sessionId, "update discord_link set last_posted_at = ?" + ROW, time(at), sessionId, webhook.id(),
                time(at));
    }

    /** A message to the campaign's webhook failed at the time, for the reason. */
    void failed(UUID sessionId, DiscordWebhook webhook, Instant at, String why) {
        state.later(sessionId, "update discord_link set last_failed_at = ?, last_failure = ?" + ROW, time(at), why,
                sessionId, webhook.id(), time(at));
    }

    /**
     * Discord said the campaign's webhook is gone at the time: nothing more is posted to it, written at once. False
     * when it was stopped already, or is the campaign's no more.
     */
    boolean stopped(UUID sessionId, DiscordWebhook webhook, Instant at, String why) {
        try {
            return links.stopped(sessionId, webhook.id(), webhook.token(), at, why) > 0;
        } finally {
            changed(sessionId);
        }
    }

    /** An instant as Postgres takes it, to the microsecond it keeps. */
    private static OffsetDateTime time(Instant at) {
        return OffsetDateTime.ofInstant(at.truncatedTo(ChronoUnit.MICROS), ZoneOffset.UTC);
    }
}
