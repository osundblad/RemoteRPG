package se.eris.rrpg.remoterpg.service;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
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

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Personal calendar feeds: a signed-in user's has the planned sessions of all their campaigns (those they play and
 * those they run), a guest's those of their one campaign. A feed's address holds a secret token, as calendars fetch it
 * without signing in; it is made the first time its owner asks for it, and anew when they ask for a new one. The old
 * address then shows an empty calendar for {@link #EMPTY_FOR} (so the calendars that have it drop its sessions; an
 * error would leave them as they were) and answers Gone after that. Each fetch is noted, Google's apart from the
 * others', so a player can be told when Google's copy may be behind.
 */
@Service
public class CalendarFeeds {

    /** The path of the feeds, the token in its {@code key} (which the access log leaves out). */
    public static final String PATH = "/api/calendar.ics";
    /** How long a replaced address shows an empty calendar before it answers Gone. */
    static final Duration EMPTY_FOR = Duration.ofDays(30);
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
    private final Clock clock = Clock.systemUTC();

    public CalendarFeeds(CalendarFeedRepository feeds, PlannedSessionRepository planned,
                         ParticipantRepository participants, GameSessionRepository sessions, CampaignDiscord discord) {
        this.feeds = feeds;
        this.planned = planned;
        this.participants = participants;
        this.sessions = sessions;
        this.discord = discord;
    }

    /** The member's feed (the user's, for a signed-in one), made now when they have none. */
    public CalendarFeedDto address(Memberships.Member member) {
        return member.userId() != null ? addressOfUser(member.userId()) : dto(feedOf(null, member.participantId()));
    }

    /** A new address for the member's feed: the old one stops showing their sessions at once. */
    public CalendarFeedDto renew(Memberships.Member member) {
        return member.userId() != null ? renewOfUser(member.userId()) : dto(renewed(null, member.participantId()));
    }

    /** The signed-in user's feed, made now when they have none. */
    public CalendarFeedDto addressOfUser(UUID userId) {
        return dto(feedOf(userId, null));
    }

    /** A new address for the signed-in user's feed. */
    public CalendarFeedDto renewOfUser(UUID userId) {
        return dto(renewed(userId, null));
    }

    /** How the member's feed stands; null when they have none yet. */
    public CalendarFeedStateDto stateOf(Memberships.Member member) {
        return current(member.userId(), member.userId() == null ? member.participantId() : null)
                .map(feed -> new CalendarFeedStateDto(kind(feed), feed.getGoogleFetchedAt(), feed.getOtherFetchedAt()))
                .orElse(null);
    }

    /**
     * The calendar at the address with the token, for the calendar asking ({@code userAgent}, which tells Google's
     * apart): 404 for an unknown token, 410 for an address replaced long ago.
     */
    public String render(String token, String userAgent) {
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
    IcsCalendar.Event event(PlannedSession session, String campaign) {
        String url = discord.publicUrl();
        String note = session.getNote() == null ? "" : session.getNote();
        String description = url == null ? note : (note.isEmpty() ? "" : note + "\n\n") + "Open the game: " + url;
        return new IcsCalendar.Event(session.getId() + "@remoterpg", session.getUpdatedAt(), session.getStartsAt(),
                session.endsAt(), session.getSequence(), campaign, description, url, session.cancelled());
    }

    private List<UUID> campaignsOf(CalendarFeed feed) {
        if (feed.getUserId() != null) {
            return participants.findByUserIdOrderByCreatedAtDesc(feed.getUserId()).stream()
                    .map(Participant::getSessionId)
                    .distinct()
                    .toList();
        }
        Participant guest = participants.findCommitted(Set.of(feed.getParticipantId())).get(feed.getParticipantId());
        return guest == null ? List.of() : List.of(guest.getSessionId());
    }

    private void noteFetch(CalendarFeed feed, String userAgent, Instant now) {
        boolean google = userAgent != null && userAgent.toLowerCase(Locale.ROOT).contains("google");
        Instant before = now.minus(FETCH_NOTED);
        if (google) {
            feeds.fetchedByGoogle(feed.getId(), now, before);
        } else {
            feeds.fetchedByOther(feed.getId(), now, before);
        }
    }

    private Optional<CalendarFeed> current(UUID userId, UUID participantId) {
        return userId != null ? feeds.findByUserIdAndReplacedAtIsNull(userId)
                : feeds.findByParticipantIdAndReplacedAtIsNull(participantId);
    }

    private CalendarFeed feedOf(UUID userId, UUID participantId) {
        Optional<CalendarFeed> existing = current(userId, participantId);
        if (existing.isPresent()) {
            return existing.get();
        }
        try {
            return feeds.saveAndFlush(new CalendarFeed(newToken(), userId, participantId, now()));
        } catch (DataIntegrityViolationException e) {
            // Made at the same time by another request of theirs
            return current(userId, participantId).orElseThrow(() -> e);
        }
    }

    private CalendarFeed renewed(UUID userId, UUID participantId) {
        current(userId, participantId).ifPresent(old -> {
            old.setReplacedAt(now());
            feeds.saveAndFlush(old);
        });
        return feedOf(userId, participantId);
    }

    private CalendarFeedDto dto(CalendarFeed feed) {
        return new CalendarFeedDto(PATH + "?key=" + feed.getToken(), kind(feed), feed.getGoogleFetchedAt(),
                feed.getOtherFetchedAt());
    }

    private static String kind(CalendarFeed feed) {
        return feed.getUserId() != null ? ACCOUNT : GAME;
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
