package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Lazy;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.DiscordLink;
import se.eris.rrpg.remoterpg.domain.DiscordOptions;
import se.eris.rrpg.remoterpg.domain.DiscordWebhook;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.dto.DiscordPostResult;
import se.eris.rrpg.remoterpg.dto.DiscordSettingsDto;
import se.eris.rrpg.remoterpg.dto.HandoutDto;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.repository.DiscordLinkRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.service.Errors.badRequest;
import static se.eris.rrpg.remoterpg.service.Errors.notFound;

/**
 * A campaign's Discord channel: its GM connects one by pasting a channel webhook's link on the Campaign page (checked
 * with Discord at once), chooses what is posted ({@link DiscordOptions}), and announces the session's start, mentioning
 * the players who sign in with Discord and are not on the board yet. A handout the GM opens for all the players is
 * posted by itself ({@link #handoutOpened}), as are the turns of away players ({@link DiscordTurns}).
 * <p>
 * The webhook's link never leaves the server: the GM is told its name in Discord. Talking to Discord happens on
 * virtual threads, never in the campaign's turn: the GM's requests that wait for Discord ({@link #connect},
 * {@link #test}, {@link #announce}) answer with a future. A server can turn Discord off
 * ({@code rrpg.discord.enabled}): then nothing is posted and the GM is not offered it.
 */
@Service
public class CampaignDiscord {

    private static final Logger log = LoggerFactory.getLogger(CampaignDiscord.class);

    static final String TURNED_OFF = "Discord is turned off on this server";
    static final String NOT_A_LINK = "That isn't a Discord webhook link: it starts with https://discord.com/api/webhooks/";
    static final String UNKNOWN_WEBHOOK = "Discord doesn't know this webhook: it was deleted, or the link was cut "
            + "short when copying";
    static final String NO_ANSWER = "Discord didn't answer. Try again in a moment";
    static final String NOT_CONNECTED = "No Discord channel is connected";

    private final boolean available;
    /** The server's public address without a slash at the end; null when not known. */
    private final @Nullable String publicUrl;
    private final DiscordLinkRepository links;
    private final DiscordChannels channels;
    private final DiscordClient client;
    private final DiscordPosts posts;
    private final GameSessionRepository sessions;
    private final ParticipantRepository participants;
    private final UserIdentityRepository identities;
    private final PresenceTracker presence;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    private final Executor executor;

    /**
     * Presence comes lazily: the presence service sends its events through {@code ws.BoardEventPublisher}, which hands
     * them to the Discord channels ({@link DiscordEvents}).
     */
    @Autowired
    public CampaignDiscord(@Value("${rrpg.discord.enabled:true}") boolean available,
                           @Value("${rrpg.public-url:}") String publicUrl, DiscordLinkRepository links,
                           DiscordChannels channels, DiscordClient client, DiscordPosts posts, GameSessionRepository sessions,
                           ParticipantRepository participants, UserIdentityRepository identities,
                           @Lazy PresenceTracker presence, ApplicationEventPublisher events) {
        this(available, publicUrl, links, channels, client, posts, sessions, participants, identities, presence, events,
                Clock.systemUTC(), command -> Thread.ofVirtual().name("discord").start(command));
    }

    CampaignDiscord(boolean available, String publicUrl, DiscordLinkRepository links, DiscordChannels channels,
                    DiscordClient client, DiscordPosts posts, GameSessionRepository sessions, ParticipantRepository participants,
                    UserIdentityRepository identities, PresenceTracker presence, ApplicationEventPublisher events,
                    Clock clock, Executor executor) {
        this.available = available;
        String url = publicUrl == null ? "" : publicUrl.strip().replaceAll("/+$", "");
        this.publicUrl = url.isEmpty() ? null : url;
        this.links = links;
        this.channels = channels;
        this.client = client;
        this.posts = posts;
        this.sessions = sessions;
        this.participants = participants;
        this.identities = identities;
        this.presence = presence;
        this.events = events;
        this.clock = clock;
        this.executor = executor;
    }

    /** Whether this server posts to Discord. */
    public boolean available() {
        return available;
    }

    /** The server's public address without a slash at the end, for links to the game; null when not known. */
    public String publicUrl() {
        return publicUrl;
    }

    /** How a campaign's channel stands, for the GM planning a session. */
    public enum Channel {
        /** None connected, or this server posts nowhere. */
        NONE,
        /** One that takes messages. */
        CONNECTED,
        /** One whose webhook was deleted in Discord. */
        STOPPED
    }

    /** How the campaign's channel stands. */
    public Channel channel(UUID sessionId) {
        if (!available) {
            return Channel.NONE;
        }
        return links.findById(sessionId)
                .map(link -> link.getStoppedAt() == null ? Channel.CONNECTED : Channel.STOPPED)
                .orElse(Channel.NONE);
    }

    /** When the campaign's channel calls its planned sessions to mind: never without a channel taking messages. */
    public DiscordOptions.SessionReminders remindersOf(UUID sessionId) {
        if (channel(sessionId) != Channel.CONNECTED) {
            return DiscordOptions.SessionReminders.NONE;
        }
        GameSession session = sessions.findCommitted(Set.of(sessionId)).get(sessionId);
        return session == null ? DiscordOptions.SessionReminders.NONE : session.getRules().discord().reminders();
    }

    /**
     * Posts a message about the campaign's planned sessions which the GM waits for (one planned, moved or canceled);
     * never fails: the outcome says whether it was posted, and why not.
     */
    public CompletableFuture<DiscordPosts.Outcome> postSchedule(UUID sessionId, String content) {
        Optional<DiscordWebhook> webhook = takingMessages(sessionId);
        GameSession session = webhook.isEmpty() ? null : sessions.findCommitted(Set.of(sessionId)).get(sessionId);
        if (session == null) {
            return CompletableFuture.completedFuture(new DiscordPosts.Outcome(false, NOT_CONNECTED));
        }
        return posts.post(sessionId, webhook.get(), message(session, content, List.of()),
                DiscordPosts.Patience.NOW);
    }

    /**
     * Queues a message about the campaign's planned sessions that nobody waits for (a player who can't make one, a
     * reminder), when the campaign's channel takes messages; never throws.
     */
    public void postScheduleLater(UUID sessionId, String content) {
        try {
            Optional<DiscordWebhook> webhook = takingMessages(sessionId);
            GameSession session = webhook.isEmpty() ? null : sessions.findCommitted(Set.of(sessionId)).get(sessionId);
            if (session != null) {
                posts.post(sessionId, webhook.get(), message(session, content, List.of()),
                        DiscordPosts.Patience.LATER);
            }
        } catch (RuntimeException e) {
            log.warn("Could not post about a planned session of campaign {} to Discord: {}", sessionId,
                    e.getClass().getSimpleName());
        }
    }

    private Optional<DiscordWebhook> takingMessages(UUID sessionId) {
        return available ? channels.takingMessages(sessionId) : Optional.empty();
    }

    /** GM: the campaign's channel, as the Campaign page shows it. */
    public DiscordSettingsDto settings(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        return settingsOf(sessionId);
    }

    /**
     * GM: connects the campaign to the channel of a webhook's link, in place of the one it had: Discord is asked about
     * the webhook first (which posts nothing), and a link it does not know is refused. The future fails with the
     * refusal.
     */
    public CompletableFuture<DiscordSettingsDto> connect(ParticipantPrincipal actor, UUID sessionId, String link) {
        Authorization.requireGm(actor, sessionId);
        requireAvailable();
        DiscordWebhook webhook = DiscordWebhook.parse(link).orElseThrow(() -> badRequest(NOT_A_LINK));
        return CompletableFuture.supplyAsync(() -> switch (client.lookUp(webhook)) {
            case DiscordClient.Taken taken -> {
                String name = taken.webhookName().strip();
                try {
                    links.save(new DiscordLink(sessionId, webhook,
                            name.length() > 100 ? name.substring(0, 100) : name, now()));
                } finally {
                    channels.changed(sessionId);
                }
                log.info("Campaign {} connected to a Discord channel", sessionId);
                events.publishEvent(new DiscordChanged(sessionId));
                yield settingsOf(sessionId);
            }
            case DiscordClient.Gone _ -> throw badRequest(UNKNOWN_WEBHOOK);
            case DiscordClient.Refused refused -> throw badRequest(refused.why());
            case DiscordClient.Wait _, DiscordClient.NoAnswer _ -> throw badRequest(NO_ANSWER);
        }, executor);
    }

    /** GM: disconnects the campaign's channel; nothing more is posted, and the link is forgotten. */
    public DiscordSettingsDto disconnect(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        boolean connected;
        try {
            connected = links.existsById(sessionId);
            if (connected) {
                links.deleteById(sessionId);
            }
        } finally {
            // Also when there is no row: one deleted before, whose answer was lost, may still be posted to
            channels.changed(sessionId);
        }
        if (connected) {
            log.info("Campaign {} disconnected its Discord channel", sessionId);
            events.publishEvent(new DiscordChanged(sessionId));
        }
        return settingsOf(sessionId);
    }

    /** GM: what the campaign posts (null: the defaults). */
    @Transactional
    public DiscordSettingsDto options(ParticipantPrincipal actor, UUID sessionId, @Nullable DiscordOptions options) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        session.setRules(session.getRules().withDiscord(options == null ? DiscordOptions.DEFAULT : options));
        events.publishEvent(new DiscordChanged(sessionId));
        return settingsOf(sessionId);
    }

    /** GM: posts a message saying what the campaign will post, to see that the channel works. */
    public CompletableFuture<DiscordPostResult> test(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        DiscordWebhook webhook = connected(sessionId);
        GameSession session = sessions.require(sessionId);
        return postNow(sessionId, webhook, message(session,
                DiscordTexts.test(session.getName(), session.getRules().discord()), List.of()));
    }

    /**
     * GM: posts that the session is starting, with a link to the game, mentioning the players who sign in with Discord
     * and are not on the board yet.
     */
    public CompletableFuture<DiscordPostResult> announce(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        DiscordWebhook webhook = connected(sessionId);
        GameSession session = sessions.require(sessionId);
        List<String> mentions = discordIds(players(sessionId).stream()
                .filter(p -> presence.presenceOf(sessionId, p.getId()) == Presence.DISCONNECTED)
                .toList()).values().stream().toList();
        return postNow(sessionId, webhook, message(session,
                DiscordTexts.sessionStarts(session.getName(), publicUrl, mentions), mentions));
    }

    /**
     * A handout the GM opened for the players, as the GM's event has it: one for all the players is posted by its
     * title, when the campaign's channel takes messages and its options say so. Only queued here (see
     * {@link DiscordPosts}), so it holds up nothing; never throws.
     */
    public void handoutOpened(UUID sessionId, @Nullable HandoutDto handout) {
        if (!available || handout == null || !handout.toAll() || handout.recapOf() != null) {
            return;
        }
        try {
            Optional<DiscordWebhook> webhook = channels.takingMessages(sessionId);
            GameSession session = webhook.isEmpty() ? null : sessions.require(sessionId);
            if (session != null && session.getRules().discord().handouts()) {
                posts.post(sessionId, webhook.get(), message(session,
                        DiscordTexts.handout(handout.title(), publicUrl), List.of()), DiscordPosts.Patience.LATER);
            }
        } catch (RuntimeException e) {
            log.warn("Could not post a handout of campaign {} to Discord: {}", sessionId, e.getClass().getSimpleName());
        }
    }

    /**
     * A recap shown to every player for the first time, whose GM asked for it to be posted: its title and text, when
     * the campaign's channel takes messages. Recaps are not posted as other handouts are ({@link #handoutOpened}).
     * Only queued, once the change has been committed; never throws.
     */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void recapShown(RecapShown recap) {
        if (!available) {
            return;
        }
        UUID sessionId = recap.sessionId();
        try {
            Optional<DiscordWebhook> webhook = channels.takingMessages(sessionId);
            if (webhook.isPresent()) {
                posts.post(sessionId, webhook.get(), message(sessions.require(sessionId),
                        DiscordTexts.recap(recap.title(), recap.text(), publicUrl), List.of()),
                        DiscordPosts.Patience.LATER);
            }
        } catch (RuntimeException e) {
            log.warn("Could not post a recap of campaign {} to Discord: {}", sessionId, e.getClass().getSimpleName());
        }
    }

    /**
     * Posts that it is the PCs' turn in the round, mentioning their players who sign in with Discord, when the
     * campaign's channel takes messages and its options say so: for {@link DiscordTurns}, which knows who is away.
     */
    void turn(UUID sessionId, List<String> pcs, int round, List<Participant> players) {
        Optional<DiscordWebhook> webhook = channels.takingMessages(sessionId);
        GameSession session = webhook.isEmpty() ? null : sessions.require(sessionId);
        if (session == null || !session.getRules().discord().turnPings()) {
            return;
        }
        Map<UUID, String> discordIds = discordIds(players);
        List<DiscordTexts.Player> named = players.stream()
                .map(p -> new DiscordTexts.Player(p.getDisplayName(), discordIds.get(p.getId())))
                .toList();
        posts.post(sessionId, webhook.get(), message(session,
                DiscordTexts.turn(pcs, round, named, publicUrl), List.copyOf(discordIds.values())),
                DiscordPosts.Patience.LATER);
    }

    /** Whether the campaign's channel takes messages and posts turns: for {@link DiscordTurns}, before it looks. */
    boolean postsTurns(UUID sessionId) {
        return available && channels.takingMessages(sessionId).isPresent()
                && sessions.require(sessionId).getRules().discord().turnPings();
    }

    private CompletableFuture<DiscordPostResult> postNow(UUID sessionId, DiscordWebhook webhook,
                                                         DiscordClient.Message message) {
        return posts.post(sessionId, webhook, message, DiscordPosts.Patience.NOW)
                .thenApply(outcome -> new DiscordPostResult(outcome.posted(), outcome.why(), settingsOf(sessionId)));
    }

    private DiscordClient.@NonNull Message message(GameSession session, String content, List<String> mentions) {
        return new DiscordClient.Message(content, DiscordTexts.username(session.getName()),
                publicUrl == null ? null : publicUrl + "/logo-512.png", mentions);
    }

    /** The webhook of the campaign's channel, which takes messages; refused when there is none. */
    private @NonNull DiscordWebhook connected(UUID sessionId) {
        requireAvailable();
        return channels.takingMessages(sessionId).orElseThrow(() -> notFound(NOT_CONNECTED));
    }

    private void requireAvailable() {
        if (!available) {
            throw notFound(TURNED_OFF);
        }
    }

    DiscordSettingsDto settingsOf(UUID sessionId) {
        if (!available) {
            return new DiscordSettingsDto(false, false, null, false, null, null, null, null, null,
                    DiscordOptions.DEFAULT, List.of(), List.of());
        }
        DiscordOptions options = sessions.require(sessionId).getRules().discord();
        List<Participant> players = players(sessionId);
        Map<UUID, String> discordIds = discordIds(players);
        Map<Boolean, List<String>> names = players.stream().collect(Collectors.partitioningBy(
                p -> discordIds.containsKey(p.getId()),
                Collectors.mapping(Participant::getDisplayName, Collectors.toList())));
        return channels.read(sessionId)
                .map(link -> new DiscordSettingsDto(true, true, link.getWebhookName(), link.getThreadId() != null,
                        link.getConnectedAt(), link.getLastPostedAt(), link.getLastFailedAt(), link.getLastFailure(),
                        link.getStoppedAt(), options, names.get(true), names.get(false)))
                .orElseGet(() -> new DiscordSettingsDto(true, false, null, false, null, null, null, null, null,
                        options, names.get(true), names.get(false)));
    }

    /** The campaign's players, first joined first. */
    private @NonNull List<Participant> players(UUID sessionId) {
        return participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                .filter(p -> p.getRole() == Role.PLAYER)
                .toList();
    }

    /** The Discord ids of those of the participants who sign in with Discord, by participant. */
    private Map<UUID, String> discordIds(Collection<Participant> people) {
        Map<UUID, UUID> userOf = people.stream().filter(p -> p.getUserId() != null)
                .collect(Collectors.toMap(Participant::getId, Participant::getUserId, (a, _) -> a,
                        LinkedHashMap::new));
        if (userOf.isEmpty()) {
            return Map.of();
        }
        Map<UUID, String> discordOfUser = identities.findByUserIdIn(userOf.values()).stream()
                .filter(identity -> identity.getProvider() == SignInProvider.DISCORD)
                .collect(Collectors.toMap(UserIdentity::getUserId, UserIdentity::getSubject, (a, _) -> a));
        return userOf.entrySet().stream()
                .filter(entry -> discordOfUser.containsKey(entry.getValue()))
                .collect(Collectors.toMap(Map.Entry::getKey, entry -> discordOfUser.get(entry.getValue()),
                        (a, _) -> a, LinkedHashMap::new));
    }

    /** Now, as the database keeps it. */
    private @NonNull Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
