package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.PlannedSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.HomeRecapDto;
import se.eris.rrpg.remoterpg.dto.LoginScheduleDto;
import se.eris.rrpg.remoterpg.dto.PlanSessionRequest;
import se.eris.rrpg.remoterpg.dto.PlannedSessionDto;
import se.eris.rrpg.remoterpg.dto.ScheduleChangeDto;
import se.eris.rrpg.remoterpg.dto.ScheduleDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.HomeRecapRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.service.Errors.badRequest;
import static se.eris.rrpg.remoterpg.service.Errors.forbidden;
import static se.eris.rrpg.remoterpg.service.Errors.notFound;

/**
 * A campaign's planned sessions: its GMs plan, move and cancel them, from the board or from their row on the home page,
 * and post that in the campaign's Discord channel when they like; its players say when they can't make one (which is
 * posted there by itself). Everybody in the campaign sees them in their own time, and has them in their calendar
 * through their feed ({@link CalendarFeeds}). A change reaches the boards at once ({@link ScheduleChanged}).
 * <p>
 * A session moved keeps the start it had, shown until that has passed; a canceled one stays, marked so, until its
 * start has passed. The campaign's clock is the time zone of the session planned last.
 */
@Service
public class SessionSchedule {

    static final int MIN_MINUTES = 30;
    static final int MAX_MINUTES = 12 * 60;
    static final int MAX_NOTE = 200;
    /** The most sessions planned ahead at once. */
    static final int MAX_AHEAD = 20;
    /** How far ahead a session may be planned. */
    static final Duration FURTHEST = Duration.ofDays(2 * 365);
    static final String PASSED = "That time has passed";
    static final String TOO_FAR = "Plan at most two years ahead";
    static final String TOO_MANY = "A campaign plans at most " + MAX_AHEAD + " sessions ahead";
    static final String NOT_A_ZONE = "Unknown time zone";
    static final String NOT_PLANNED = "No such session";
    static final String CANCELED = "That session is canceled: plan a new one";
    static final String OVER = "That session is over";
    static final String GM_ONLY = "Only the Game Master plans sessions";
    static final String PLAYERS_ONLY = "Only players say whether they can make it";
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    /**
     * How long after it was shown a recap is linked to on the home page at most; sooner gone when the next session after
     * that has ended. Shorter than the planned sessions read ({@link CalendarFeeds#KEPT_FOR}).
     */
    static final Duration RECAP_SHOWN_FOR = Duration.ofDays(60);

    private final PlannedSessionRepository planned;
    private final ParticipantRepository participants;
    private final GameSessionRepository sessions;
    private final CampaignDiscord discord;
    private final CalendarFeeds feeds;
    private final ApplicationEventPublisher events;
    private final HomeRecapRepository recaps;
    /** What a recap is dated by for the players. */
    private final PastSessions pastSessions;
    private final PlayState state;
    private final Clock clock = Clock.systemUTC();
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public SessionSchedule(PlannedSessionRepository planned, ParticipantRepository participants,
                           GameSessionRepository sessions, CampaignDiscord discord, CalendarFeeds feeds,
                           ApplicationEventPublisher events, HomeRecapRepository recaps, PastSessions pastSessions,
                           PlayState state, Limits limits) {
        this.state = state;
        this.limits = limits;
        this.recaps = recaps;
        this.pastSessions = pastSessions;
        this.planned = planned;
        this.participants = participants;
        this.sessions = sessions;
        this.discord = discord;
        this.feeds = feeds;
        this.events = events;
    }

    /** A file to download: its name and what is in it. */
    public record Download(String filename, String body) {
    }

    /** The member's campaign's sessions, as they see them. */
    public @NonNull ScheduleDto of(Memberships.Member member) {
        Instant now = now();
        return scheduleOf(member, sessionsOf(List.of(member.sessionId()), now).getOrDefault(member.sessionId(),
                List.of()), now);
    }

    /** The sessions of each of the members' campaigns, as each sees them: for the home page. */
    public @NonNull List<LoginScheduleDto> ofAll(List<Memberships.Member> members) {
        Instant now = now();
        Map<UUID, List<PlannedSession>> byCampaign = sessionsOf(
                members.stream().map(Memberships.Member::sessionId).distinct().toList(), now);
        return members.stream()
                .map(member -> new LoginScheduleDto(member.participantId(),
                        scheduleOf(member, byCampaign.getOrDefault(member.sessionId(), List.of()), now)))
                .toList();
    }

    /** GM: plans a session, posted in the campaign's Discord channel when asked. */
    public CompletableFuture<ScheduleChangeDto> plan(Memberships.Member gm, PlanSessionRequest request) {
        requireGm(gm);
        Instant now = now();
        Plan plan = checked(request, now, null);
        PlannedSession session = whileGm(gm, () -> {
            long ahead = sessionsOf(List.of(gm.sessionId()), now).getOrDefault(gm.sessionId(), List.of()).stream()
                    .filter(other -> !other.canceled())
                    .count();
            if (ahead >= MAX_AHEAD) {
                throw badRequest(TOO_MANY);
            }
            PlannedSession made = planned.saveAndFlush(new PlannedSession(gm.sessionId(), plan.start(),
                    plan.minutes(), plan.zone(), plan.note(), now));
            changed(gm.sessionId());
            return made;
        });
        return posted(gm, request.post(), () -> DiscordTexts.sessionPlanned(session.getStartsAt(), session.getNote(),
                discord.publicUrl()));
    }

    /** GM: changes a planned session's time, length or note; posted in Discord when asked. */
    public CompletableFuture<ScheduleChangeDto> change(Memberships.Member gm, UUID plannedId,
                                                        PlanSessionRequest request) {
        requireGm(gm);
        Instant now = now();
        Changed done = whileGm(gm, () -> {
            PlannedSession before = ahead(gm, plannedId, now);
            return changedTo(gm, before, checked(request, now, before.getNote()), now);
        });
        PlannedSession session = done.session();
        return posted(gm, request.post(), () -> done.from().equals(session.getStartsAt())
                ? DiscordTexts.sessionPlanned(session.getStartsAt(), session.getNote(), discord.publicUrl())
                : DiscordTexts.sessionMoved(done.from(), session.getStartsAt(), session.getNote(),
                        discord.publicUrl()));
    }

    /** A planned session after a change, and when it started before it. */
    private record Changed(PlannedSession session, Instant from) {
    }

    private @NonNull Changed changedTo(Memberships.Member gm, PlannedSession session, Plan plan, Instant now) {
        Instant from = session.getStartsAt();
        boolean retimed = session.retime(plan.start(), plan.minutes(), now);
        boolean renoted = !Objects.equals(session.getNote(), plan.note()) || !session.getTimeZone().equals(plan.zone());
        if (renoted) {
            session.setNote(plan.note());
            session.setTimeZone(plan.zone());
            session.setUpdatedAt(now);
        }
        if (retimed || renoted) {
            planned.saveAndFlush(session);
            changed(gm.sessionId());
        }
        return new Changed(session, from);
    }

    /** GM: cancels a planned session; posted in Discord when asked, with the next one planned. */
    public CompletableFuture<ScheduleChangeDto> cancel(Memberships.Member gm, UUID plannedId, boolean post) {
        requireGm(gm);
        Instant now = now();
        PlannedSession session = whileGm(gm, () -> {
            PlannedSession canceled = ahead(gm, plannedId, now);
            canceled.cancel(now);
            planned.saveAndFlush(canceled);
            changed(gm.sessionId());
            return canceled;
        });
        Instant next = sessionsOf(List.of(gm.sessionId()), now).getOrDefault(gm.sessionId(), List.of()).stream()
                .filter(other -> !other.canceled() && other.getStartsAt().isAfter(session.getStartsAt()))
                .map(PlannedSession::getStartsAt)
                .findFirst()
                .orElse(null);
        return posted(gm, post, () -> DiscordTexts.sessionCanceled(session.getStartsAt(), next));
    }

    /**
     * Cancels every session of the campaign that has not started, as nobody is left to run it: within the change that
     * took its last GM, and not posted in Discord, where nobody chose to.
     */
    void callOff(UUID campaignId) {
        Instant now = now();
        List<PlannedSession> ahead = planned
                .findBySessionIdInAndStartsAtAfterOrderByStartsAt(List.of(campaignId), now).stream()
                .filter(session -> !session.canceled())
                .toList();
        if (!ahead.isEmpty()) {
            ahead.forEach(session -> session.cancel(now));
            planned.saveAllAndFlush(ahead);
            changed(campaignId);
        }
    }

    /**
     * A player can't make a planned session, or can after all: the GMs see it at once, and the campaign's Discord
     * channel is told (when it has one) when that changed anything.
     */
    public ScheduleDto absent(Memberships.Member player, UUID plannedId, boolean absent) {
        if (player.role() != Role.PLAYER) {
            throw forbidden(PLAYERS_ONLY);
        }
        PlannedSession session = ahead(player, plannedId, now());
        int changed = absent ? planned.addAbsent(plannedId, player.participantId())
                : planned.removeAbsent(plannedId, player.participantId());
        if (changed > 0) {
            changed(player.sessionId());
            discord.postScheduleLater(player.sessionId(), absent
                    ? DiscordTexts.cantMakeIt(player.name(), session.getStartsAt())
                    : DiscordTexts.canMakeIt(player.name(), session.getStartsAt()));
        }
        return of(player);
    }

    /** One planned session as a calendar file, named by the campaign and its day in the campaign's clock. */
    public @NonNull Download download(Memberships.Member member, UUID plannedId) {
        PlannedSession session = planned.findById(plannedId)
                .filter(found -> found.getSessionId().equals(member.sessionId()))
                .orElseThrow(() -> notFound(NOT_PLANNED));
        GameSession campaign = sessions.findCommitted(Set.of(member.sessionId())).get(member.sessionId());
        String name = campaign == null ? "RemoteRPG" : campaign.getName();
        String day = DAY.format(session.getStartsAt().atZone(zone(session.getTimeZone())));
        String filename = (name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", " ").strip() + " " + day).strip() + ".ics";
        return new Download(filename, IcsCalendar.single(feeds.event(session, name)));
    }

    // ---- checks ----

    /** A request's session, checked: the note on one line and trimmed, empty as none. */
    private record Plan(Instant start, int minutes, String zone, String note) {
    }

    private @NonNull Plan checked(PlanSessionRequest request, Instant now, @Nullable String noteBefore) {
        if (request.minutes() < MIN_MINUTES || request.minutes() > MAX_MINUTES) {
            throw badRequest("A session lasts from half an hour to 12 hours");
        }
        String zone = request.timeZone().strip();
        try {
            ZoneId.of(zone);
        } catch (DateTimeException e) {
            throw badRequest(NOT_A_ZONE);
        }
        Instant start = request.startsAt().truncatedTo(ChronoUnit.MINUTES);
        if (!start.plus(request.minutes(), ChronoUnit.MINUTES).isAfter(now)) {
            throw badRequest(PASSED);
        }
        if (start.isAfter(now.plus(FURTHEST))) {
            throw badRequest(TOO_FAR);
        }
        String note = request.note() == null ? "" : request.note().replaceAll("\\s+", " ").strip();
        if (note.length() > MAX_NOTE) {
            throw badRequest("A note is at most " + MAX_NOTE + " characters");
        }
        limits.requireLength(Limit.SESSION_NOTE_LENGTH, "A note", note, noteBefore);
        return new Plan(start, request.minutes(), zone, note.isEmpty() ? null : note);
    }

    /** One of the member's campaign's sessions that is neither canceled nor over. */
    private PlannedSession ahead(Memberships.Member member, UUID plannedId, Instant now) {
        PlannedSession session = planned.findById(plannedId)
                .filter(found -> found.getSessionId().equals(member.sessionId()))
                .orElseThrow(() -> notFound(NOT_PLANNED));
        if (session.canceled()) {
            throw badRequest(CANCELED);
        }
        if (!session.endsAt().isAfter(now)) {
            throw badRequest(OVER);
        }
        return session;
    }

    private static void requireGm(Memberships.Member member) {
        if (!member.gm()) {
            throw forbidden(GM_ONLY);
        }
    }

    /**
     * Makes a GM's change in the campaign's turn, in one transaction, while they still are its GM there: a session
     * planned or changed as the last GM left would otherwise stand after {@link #callOff}, with nobody to cancel it.
     */
    private <T> T whileGm(Memberships.Member gm, Supplier<T> change) {
        AtomicReference<T> made = new AtomicReference<>();
        state.inCampaignTurn(gm.sessionId(), () -> {
            participants.findByIdAndSessionId(gm.participantId(), gm.sessionId())
                    .filter(now -> now.getRole() == Role.GM)
                    .orElseThrow(() -> forbidden(GM_ONLY));
            return change.get();
        }, made::set);
        return made.get();
    }

    // ---- what the members see ----

    /** The campaigns' sessions that started at most {@link CalendarFeeds#KEPT_FOR} ago, by campaign, earliest first. */
    private Map<UUID, List<PlannedSession>> sessionsOf(Collection<UUID> campaigns, Instant now) {
        if (campaigns.isEmpty()) {
            return Map.of();
        }
        return planned.findBySessionIdInAndStartsAtAfterOrderByStartsAt(campaigns, now.minus(CalendarFeeds.KEPT_FOR))
                .stream()
                .collect(Collectors.groupingBy(PlannedSession::getSessionId, LinkedHashMap::new, Collectors.toList()));
    }

    private @NonNull ScheduleDto scheduleOf(Memberships.Member member, List<PlannedSession> all, Instant now) {
        List<PlannedSession> shown = all.stream()
                .filter(session -> session.canceled() ? session.getStartsAt().isAfter(now)
                        : session.endsAt().isAfter(now))
                .toList();
        Set<UUID> absentIds = new HashSet<>();
        shown.forEach(session -> absentIds.addAll(session.getAbsent()));
        Map<UUID, Participant> absentees = absentIds.isEmpty() ? Map.of() : participants.findCommitted(absentIds);
        List<PlannedSessionDto> dtos = shown.stream()
                .map(session -> new PlannedSessionDto(session.getId(), session.getStartsAt(), session.getMinutes(),
                        session.getTimeZone(), session.getNote(), session.getMovedFrom(), session.canceled(),
                        session.getSequence(), session.getChangedAt(),
                        session.getAbsent().stream()
                                .map(absentees::get)
                                .filter(Objects::nonNull)
                                .map(Participant::getDisplayName)
                                .sorted(String.CASE_INSENSITIVE_ORDER)
                                .toList(),
                        session.getAbsent().contains(member.participantId())))
                .toList();
        List<PlannedSession> held = all.stream().filter(session -> !session.canceled()).toList();
        List<Instant> previous = new ArrayList<>(held.stream()
                .map(session -> session.getMovedFrom() != null ? session.getMovedFrom() : session.getStartsAt())
                .sorted(Comparator.reverseOrder())
                .limit(2)
                .toList());
        String zone = all.stream()
                .max(Comparator.comparing(PlannedSession::getUpdatedAt))
                .map(PlannedSession::getTimeZone)
                .orElse(null);
        String channel = member.gm() ? discord.channel(member.sessionId()).name() : null;
        HomeRecapDto recap = recaps.latestFor(member.sessionId(), member.participantId(), member.gm(),
                        now.minus(RECAP_SHOWN_FOR))
                .filter(r -> held.stream().noneMatch(session -> session.getStartsAt().isAfter(r.shownAt())
                        && !session.endsAt().isAfter(now)))
                .map(r -> member.gm() ? r : forPlayers(member.sessionId(), r))
                .orElse(null);
        return new ScheduleDto(zone, dtos, previous, member.gm(), channel, feeds.stateOf(member),
                member.userId() != null, recap);
    }

    /**
     * The recap as a player gets it: dated by what the players saw of its session, or else by when it was shown to them
     * (see {@code HandoutCommands}).
     */
    private HomeRecapDto forPlayers(UUID sessionId, HomeRecapDto recap) {
        Instant seen = pastSessions.recapDates(sessionId).seen(recap.recapOf());
        return new HomeRecapDto(recap.id(), recap.title(), recap.text(), seen != null ? seen : recap.shownAt(),
                recap.shownAt(), recap.picture());
    }

    // ---- changes ----

    private void changed(UUID sessionId) {
        events.publishEvent(new ScheduleChanged(sessionId));
    }

    /** The change's outcome, after posting it in Discord when asked (the text made only then). */
    private CompletableFuture<ScheduleChangeDto> posted(Memberships.Member gm, boolean post,
                                                        Supplier<String> text) {
        if (!post) {
            return CompletableFuture.completedFuture(new ScheduleChangeDto(of(gm), null, null));
        }
        return discord.postSchedule(gm.sessionId(), text.get())
                .thenApply(outcome -> new ScheduleChangeDto(of(gm), outcome.posted(), outcome.why()));
    }

    private static ZoneId zone(String name) {
        try {
            return ZoneId.of(name);
        } catch (DateTimeException e) {
            return ZoneId.of("UTC");
        }
    }

    private @NonNull Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
