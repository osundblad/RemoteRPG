package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.CalendarFeed;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.PlannedSession;
import se.eris.rrpg.remoterpg.dto.CalendarFeedDto;
import se.eris.rrpg.remoterpg.dto.CalendarFeedStateDto;
import se.eris.rrpg.remoterpg.repository.CalendarFeedRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;
import java.util.regex.Pattern;

/**
 * Personal calendar feeds: a signed-in user's has the planned sessions of all their campaigns (those they play and
 * those they run), a guest's those of their one campaign. A feed's address holds a secret token, as calendars fetch it
 * without signing in; it is made the first time its owner asks for it, and anew when they ask for a new one. The old
 * address then shows an empty calendar for {@link #EMPTY_FOR} (so the calendars that have it drop its sessions; an
 * error would leave them as they were) and answers Gone after that, until it is forgotten {@link #FORGOTTEN_AFTER}
 * after it was replaced. At most {@link #MADE_AT_MOST} are made for one owner a day. Each fetch is noted, Google's
 * apart from the others', so a player can be told when Google's copy may be behind.
 */
@Service
public class CalendarFeeds {

    /** The path of the feeds, the token in its {@code key} (which the access log leaves out). */
    public static final String PATH = "/api/calendar.ics";
    /** How long a replaced address shows an empty calendar before it answers Gone. */
    static final Duration EMPTY_FOR = Duration.ofDays(30);
    /** How long after it was replaced an address is kept at all: then it is forgotten, and answers Not Found. */
    static final Duration FORGOTTEN_AFTER = Duration.ofDays(90);
    /** How many addresses are made at most for one owner (a user, or a place) within {@link #MADE_WITHIN}. */
    static final int MADE_AT_MOST = 5;
    static final Duration MADE_WITHIN = Duration.ofDays(1);
    private static final Logger log = LoggerFactory.getLogger(CalendarFeeds.class);
    /**
     * The locks of the owners (users and places) whose addresses requests are counting, replacing or making now, one
     * request at a time for each owner (in memory: one instance, see CLAUDE.md), so that requests at the same moment
     * neither pass the limit together nor make an address each; an owner is forgotten once no request holds theirs.
     */
    private final Map<UUID, OwnerLock> owners = new ConcurrentHashMap<>();

    /** An owner's lock, and how many requests hold it or wait for it (changed only in the map's atomic steps). */
    private static final class OwnerLock {
        private final ReentrantLock lock = new ReentrantLock();
        private int holders;
    }
    /** How long a session that is over stays in the feeds. */
    static final Duration KEPT_FOR = Duration.ofDays(90);
    /** A fetch noted is not noted again within this. */
    private static final Duration FETCH_NOTED = Duration.ofMinutes(1);
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_-]{20,64}");
    private static final SecureRandom RANDOM = new SecureRandom();
    static final String ACCOUNT = "ACCOUNT";
    static final String GAME = "GAME";

    private final CalendarFeedRepository feeds;
    private final PlannedSessionRepository planned;
    private final ParticipantRepository participants;
    private final GameSessionRepository sessions;
    private final CampaignDiscord discord;
    private final Users users;
    private final Clock clock = Clock.systemUTC();

    public CalendarFeeds(CalendarFeedRepository feeds, PlannedSessionRepository planned,
                         ParticipantRepository participants, GameSessionRepository sessions, CampaignDiscord discord,
                         Users users) {
        this.feeds = feeds;
        this.planned = planned;
        this.participants = participants;
        this.sessions = sessions;
        this.discord = discord;
        this.users = users;
    }

    /**
     * The member's feed (the user's, for a signed-in one; else their place's, with its one campaign), made now when
     * they have none. {@code letInWith} is what let the request in as them was made with (the sign-in, or the campaign
     * login of the place): the place's user (null for a guest's place) and how many times that user had been blocked
     * (0 for a guest's place); their feed is given or made only while that is still so.
     */
    public CalendarFeedDto address(Memberships.Member member, UserAccess.KeptWith letInWith) {
        return member.userId() != null ? addressOfUser(member.userId(), letInWith.timesBlocked())
                : dto(feedOf(null, member.participantId(), letInWith.userId(), letInWith.timesBlocked()));
    }

    /** A new address for the member's feed: the old one stops showing their sessions at once. */
    public CalendarFeedDto renew(Memberships.Member member, UserAccess.KeptWith letInWith) {
        return member.userId() != null ? renewOfUser(member.userId(), letInWith.timesBlocked())
                : dto(renewed(null, member.participantId(), letInWith.userId(), letInWith.timesBlocked()));
    }

    /** The signed-in user's feed, made now when they have none ({@code letInWith} as for {@link #address}). */
    public CalendarFeedDto addressOfUser(UUID userId, int letInWith) {
        return dto(feedOf(userId, null, null, letInWith));
    }

    /** A new address for the signed-in user's feed ({@code letInWith} as for {@link #address}). */
    public CalendarFeedDto renewOfUser(UUID userId, int letInWith) {
        return dto(renewed(userId, null, null, letInWith));
    }

    /** How the member's feed stands; null when they have none yet. */
    public @Nullable CalendarFeedStateDto stateOf(Memberships.Member member) {
        return current(member.userId(), member.userId() == null ? member.participantId() : null)
                .filter(this::counts)
                .map(feed -> new CalendarFeedStateDto(kind(feed), feed.getGoogleFetchedAt(), feed.getOtherFetchedAt()))
                .orElse(null);
    }

    /**
     * The calendar at the address with the token, for the calendar asking ({@code userAgent}, which tells Google's
     * apart): 404 for an unknown token (or a forgotten one), 410 for an address replaced long ago; empty once its user
     * has been blocked
     * since it was made, and while they are blocked.
     */
    public String render(@Nullable String token, String userAgent) {
        CalendarFeed feed = (token == null || !TOKEN.matcher(token).matches() ? Optional.<CalendarFeed>empty()
                : feeds.findByToken(token))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No such calendar"));
        Instant now = now();
        if (feed.getReplacedAt() != null) {
            if (feed.getReplacedAt().plus(EMPTY_FOR).isBefore(now)) {
                throw new ResponseStatusException(HttpStatus.GONE, "This calendar address was replaced");
            }
            return IcsCalendar.feed("RemoteRPG", List.of());
        }
        if (!counts(feed)) {
            return IcsCalendar.feed("RemoteRPG", List.of()); // shows nothing, as nothing else of theirs from then works
        }
        noteFetch(feed, userAgent, now);
        List<UUID> campaigns = campaignsOf(feed);
        Map<UUID, GameSession> named = sessions.findCommitted(campaigns);
        List<IcsCalendar.Event> events = campaigns.isEmpty() ? List.of()
                : planned.findBySessionIdInAndStartsAtAfterOrderByStartsAt(campaigns, now.minus(KEPT_FOR)).stream()
                .filter(session -> !session.cancelled() || session.getStartsAt().isAfter(now))
                .filter(session -> named.containsKey(session.getSessionId()))
                .map(session -> event(session, named.get(session.getSessionId()).getName()))
                .toList();
        String name = feed.getUserId() != null || campaigns.isEmpty() ? "RemoteRPG"
                : named.get(campaigns.getFirst()) == null ? "RemoteRPG"
                : named.get(campaigns.getFirst()).getName() + " (RemoteRPG)";
        return IcsCalendar.feed(name, events);
    }

    /** A planned session as a calendar's event, under its campaign's name. */
    IcsCalendar.@NonNull Event event(PlannedSession session, String campaign) {
        String url = discord.publicUrl();
        String note = session.getNote() == null ? "" : session.getNote();
        String description = url == null ? note : (note.isEmpty() ? "" : note + "\n\n") + "Open the game: " + url;
        return new IcsCalendar.Event(session.getId() + "@remoterpg", session.getUpdatedAt(), session.getStartsAt(),
                session.endsAt(), session.getSequence(), campaign, description, url, session.cancelled());
    }

    /**
     * Whether the feed still shows its sessions: a place's is still the place of the user it was made as (or still a
     * guest's), and its user (the feed's own, or the place's) has not been blocked since it was made, and is not
     * blocked now.
     */
    private boolean counts(CalendarFeed feed) {
        UUID user = userOf(feed);
        if (feed.getParticipantId() != null && !Objects.equals(user, feed.getPlaceUserId())) {
            return false; // made while the place was somebody else's, or a guest's
        }
        int now = timesBlockedOf(user);
        return now != Users.NEVER_COUNTS && now == feed.getTimesBlocked();
    }

    /** The user whose feed it is: its own, or the user its place is now; null for a guest's. */
    private @Nullable UUID userOf(CalendarFeed feed) {
        return userOf(feed.getUserId(), feed.getParticipantId());
    }

    /** The user, or the user the place is; null for a guest's place, or one that is gone. */
    private @Nullable UUID userOf(@Nullable UUID userId, UUID participantId) {
        if (userId != null) {
            return userId;
        }
        Participant place = participants.findCommitted(Set.of(participantId)).get(participantId);
        return place == null ? null : place.getUserId();
    }

    /**
     * How many times the user has been blocked, as a feed made for them now keeps (0 without a user, for a guest's):
     * {@link Users#NEVER_COUNTS} while they are blocked, or when they are gone.
     */
    private int timesBlockedOf(@Nullable UUID userId) {
        return userId == null ? 0 : users.timesBlocked(Set.of(userId)).getOrDefault(userId, Users.NEVER_COUNTS);
    }

    private @NonNull List<UUID> campaignsOf(CalendarFeed feed) {
        if (feed.getUserId() != null) {
            return participants.findByUserIdOrderByCreatedAtDesc(feed.getUserId()).stream()
                    .map(Participant::getSessionId)
                    .distinct()
                    .toList();
        }
        Participant guest = participants.findCommitted(Set.of(feed.getParticipantId())).get(feed.getParticipantId());
        return guest == null ? List.of() : List.of(guest.getSessionId());
    }

    private void noteFetch(CalendarFeed feed, @Nullable String userAgent, Instant now) {
        boolean google = userAgent != null && userAgent.toLowerCase(Locale.ROOT).contains("google");
        Instant before = now.minus(FETCH_NOTED);
        if (google) {
            feeds.fetchedByGoogle(feed.getId(), now, before);
        } else {
            feeds.fetchedByOther(feed.getId(), now, before);
        }
    }

    private Optional<CalendarFeed> current(@Nullable UUID userId, UUID participantId) {
        return userId != null ? feeds.findByUserIdAndReplacedAtIsNull(userId)
                : feeds.findByParticipantIdAndReplacedAtIsNull(participantId);
    }

    /**
     * The feed in use, made now when there is none, or in place of one made before a block of the user, which shows
     * nothing any more; only while the user has not been blocked since the request was let in ({@code letInWith}), as
     * read before anything is made: a feed made as they are blocked keeps the count from before, and so shows nothing
     * once the block is in, and none is made once it is, also when they have been let back in since. One in use that
     * was made as the request was let in is given without the owner's lock, as it would be under it.
     */
    private CalendarFeed feedOf(UUID userId, UUID participantId, UUID placeUser, int letInWith) {
        requireNotBlockedSince(userId, participantId, placeUser, letInWith);
        Optional<CalendarFeed> inUse = current(userId, participantId)
                .filter(feed -> madeAs(feed, placeUser, letInWith));
        if (inUse.isPresent()) {
            return inUse.get();
        }
        return asOwner(userId, participantId, () -> {
            try {
                return inUseOrMade(userId, participantId, placeUser, letInWith);
            } catch (DataIntegrityViolationException e) {
                // Made at the same time by something else: looked at again, so that it is given only to a request let
                // in as it was made, and one made before a block is replaced
                return inUseOrMade(userId, participantId, placeUser, letInWith);
            }
        });
    }

    /** Whether the feed was made as a request let in as {@code placeUser}'s place (if a place's) with the count. */
    private static boolean madeAs(CalendarFeed feed, UUID placeUser, int letInWith) {
        return feed.getTimesBlocked() == letInWith && Objects.equals(feed.getPlaceUserId(), placeUser);
    }

    /**
     * Does the work under the lock of the owner's addresses (the user's, or the place's). Never within a transaction:
     * each change must be committed before the next request for the owner looks, or it would not see it.
     */
    private <T> T asOwner(@Nullable UUID userId, UUID participantId, Supplier<T> work) {
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Calendar addresses are made outside transactions");
        }
        UUID owner = userId != null ? userId : participantId;
        OwnerLock held = owners.compute(owner, (_, known) -> {
            OwnerLock lock = known == null ? new OwnerLock() : known;
            lock.holders++;
            return lock;
        });
        held.lock.lock();
        try {
            return work.get();
        } finally {
            held.lock.unlock();
            owners.computeIfPresent(owner, (_, lock) -> --lock.holders == 0 ? null : lock);
        }
    }

    /** How many owners' locks are held or waited for, for tests. */
    int lockedOwners() {
        return owners.size();
    }

    private CalendarFeed inUseOrMade(UUID userId, UUID participantId, UUID placeUser, int letInWith) {
        requireNotBlockedSince(userId, participantId, placeUser, letInWith);
        Optional<CalendarFeed> existing = current(userId, participantId);
        if (existing.isPresent() && madeAs(existing.get(), placeUser, letInWith)) {
            return existing.get();
        }
        existing.ifPresent(old -> replaceOlder(old, letInWith));
        return feeds.saveAndFlush(new CalendarFeed(newToken(), userId, participantId, placeUser, letInWith, now()));
    }

    private CalendarFeed renewed(UUID userId, UUID participantId, UUID placeUser, int letInWith) {
        // Refused at once when too many were made, not after the owner's other requests; counted again under the lock
        requireFewMadeLately(userId, participantId);
        return asOwner(userId, participantId, () -> {
            // A request from before a block, or a takeover of the place, ends none of theirs
            requireNotBlockedSince(userId, participantId, placeUser, letInWith);
            requireFewMadeLately(userId, participantId);
            current(userId, participantId).ifPresent(old -> replaceOlder(old, letInWith));
            return feedOf(userId, participantId, placeUser, letInWith);
        });
    }

    /**
     * 429 when {@link #MADE_AT_MOST} addresses have been made for the owner within {@link #MADE_WITHIN} (the first one
     * counts too), so that replaced ones do not pile up.
     */
    private void requireFewMadeLately(@Nullable UUID userId, UUID participantId) {
        Instant since = now().minus(MADE_WITHIN);
        long made = userId != null ? feeds.countByUserIdAndCreatedAtAfter(userId, since)
                : feeds.countByParticipantIdAndCreatedAtAfter(participantId, since);
        if (made >= MADE_AT_MOST) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many new calendar addresses today; try again tomorrow");
        }
    }

    /** Forgets the addresses replaced {@link #FORGOTTEN_AFTER} ago or more. */
    @Scheduled(fixedDelay = 3_600_000, initialDelay = 120_000)
    public void forgetReplaced() {
        try {
            forgetReplaced(now());
        } catch (RuntimeException e) {
            log.warn("Could not forget old calendar addresses: {}", e.getClass().getSimpleName());
        }
    }

    /** {@link #forgetReplaced()} as at {@code now}. */
    void forgetReplaced(Instant now) {
        int gone = feeds.deleteReplacedBefore(now.minus(FORGOTTEN_AFTER));
        if (gone > 0) {
            log.info("Forgot {} calendar addresses replaced long ago", gone);
        }
    }

    /**
     * Replaces the feed in use, made no later than what let the request in: one made with a higher count was made since
     * the user was last blocked, after the request was let in, and stays theirs (404).
     */
    private void replaceOlder(CalendarFeed old, int letInWith) {
        if (old.getTimesBlocked() > letInWith) {
            throw Errors.notFound("No such user");
        }
        replace(old);
    }

    /**
     * 404 when the place is no longer the place of the user the request was let in as ({@code placeUser}; null for a
     * guest's), or the user (or the user the place is) has been blocked since the request was let in, or is now; a
     * guest's place, without one, counts as 0.
     */
    private void requireNotBlockedSince(UUID userId, @Nullable UUID participantId, UUID placeUser, int letInWith) {
        UUID user = userOf(userId, participantId);
        if (letInWith == Users.NEVER_COUNTS || participantId != null && !Objects.equals(user, placeUser)
                || timesBlockedOf(user) != letInWith) {
            throw Errors.notFound("No such user");
        }
    }

    private void replace(CalendarFeed old) {
        old.setReplacedAt(now());
        feeds.saveAndFlush(old);
    }

    private @NonNull CalendarFeedDto dto(CalendarFeed feed) {
        return new CalendarFeedDto(PATH + "?key=" + feed.getToken(), kind(feed), feed.getGoogleFetchedAt(),
                feed.getOtherFetchedAt());
    }

    private static @NonNull String kind(CalendarFeed feed) {
        return feed.getUserId() != null ? ACCOUNT : GAME;
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private @NonNull Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
