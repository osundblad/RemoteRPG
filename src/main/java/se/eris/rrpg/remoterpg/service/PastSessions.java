package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Handout;
import se.eris.rrpg.remoterpg.dto.DeleteLogRequest;
import se.eris.rrpg.remoterpg.dto.DeletedLogDto;
import se.eris.rrpg.remoterpg.dto.PastSessionDto;
import se.eris.rrpg.remoterpg.dto.PastSessionLogDto;
import se.eris.rrpg.remoterpg.dto.RestoreLogRequest;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.repository.DiceRollLogRepository;
import se.eris.rrpg.remoterpg.repository.FightLogRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.HandoutRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.service.PastSessionGroups.Group;
import se.eris.rrpg.remoterpg.service.PastSessionGroups.Happened;
import se.eris.rrpg.remoterpg.service.PastSessionGroups.Planned;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * A campaign's past sessions (see {@link PastSessionGroups}): their rolls and fights as kept for {@link #keep} (a year),
 * read back by everybody as they may see them, and deleted by the GM, who may put them back for {@link #undoKeep}
 * (Undo). Rolls and fights older than a year, and those deleted longer ago than that, are removed for good every few
 * minutes.
 */
@Slf4j
@Service
public class PastSessions {

    /** How many bytes of JSON the rolls in one past session's log may take, about ten thousand ordinary ones. */
    static final long MAX_LOG_BYTES = 5_000_000;
    /** How many of them one participant's may take, so that nobody's many rolls keep the others' out. */
    static final long MAX_LOG_BYTES_EACH = 1_500_000;
    /** The most lines of its fights' logs, some hundred for each long fight. */
    static final int MAX_FIGHT_LINES = 10_000;
    /**
     * How much two times taken one after the other may differ the other way: a fight may be said to have started a
     * little later than its first line.
     */
    private static final Duration CLOCK_MARGIN = Duration.ofMinutes(1);
    /** The latest time asked for: the database holds none much later, and no session is near it. */
    private static final Instant LATEST = Instant.parse("9999-12-31T00:00:00Z");

    private final DiceRollLogRepository rolls;
    private final FightLogRepository fights;
    private final PlannedSessionRepository planned;
    private final GameMapRepository maps;
    private final HandoutRepository handouts;
    private final DiceRolls diceRolls;
    private final PlayState state;
    private final ApplicationEventPublisher events;
    private final Duration keep;
    private final Duration undoKeep;

    public PastSessions(DiceRollLogRepository rolls, FightLogRepository fights, PlannedSessionRepository planned,
                        GameMapRepository maps, HandoutRepository handouts, DiceRolls diceRolls,
                        PlayState state, ApplicationEventPublisher events,
                        @Value("${rrpg.logs.keep:365d}") Duration keep,
                        @Value("${rrpg.undo.keep:30m}") Duration undoKeep) {
        this.rolls = rolls;
        this.fights = fights;
        this.planned = planned;
        this.maps = maps;
        this.handouts = handouts;
        this.diceRolls = diceRolls;
        this.state = state;
        this.events = events;
        this.keep = keep;
        this.undoKeep = undoKeep;
    }

    /**
     * The campaign's past sessions of the last year as the viewer sees them, the latest first: every planned one whose
     * time has come (with nothing rolled too), and the others by what the viewer may see happened in them.
     */
    @Transactional(readOnly = true)
    public @NonNull List<PastSessionDto> list(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireMember(actor, sessionId);
        Instant now = Instant.now();
        Instant since = now.minus(keep);
        List<Happened> happened = new ArrayList<>();
        List<Happened> all = new ArrayList<>();
        List<Instant> shown = new ArrayList<>();
        rolls.marks(sessionId, since).forEach(m -> {
            Happened roll = new Happened(m.at(), false);
            all.add(roll);
            if (!m.hidden()) {
                shown.add(m.at());
            }
            if (!m.hidden() || actor.isGm() || !m.gmsOwn() && actor.participantId().equals(m.participantId())) {
                happened.add(roll);
            }
        });
        List<FightLogRepository.Fight> fought = fights.fights(sessionId, since, null);
        fought.forEach(f -> {
            all.add(new Happened(f.startedAt(), true));
            if (actor.isGm() || f.seen()) {
                happened.add(new Happened(startedAt(f, actor), true));
            }
        });
        List<Planned> plannedSessions = plannedSince(sessionId, since, now);
        List<Handout> recaps = handouts.findBySessionId(sessionId).stream()
                .filter(Handout::isRecap)
                .filter(h -> actor.isGm() || h.isFor(actor.participantId()))
                .sorted(Comparator.comparing(Handout::getCreatedAt).reversed())
                .toList();
        List<Whole> gms = wholes(plannedSessions, all, fought);
        RecapDates dates = new RecapDates(gms, shown);
        return PastSessionGroups.group(plannedSessions, happened).stream()
                .map(g -> {
                    Whole whole = whole(g, gms);
                    Instant playersStart = !actor.isGm() ? g.start() : whole == null ? null : dates.seen(whole);
                    return dto(g, whole, playersStart, recaps);
                })
                .toList();
    }

    /** The campaign's planned sessions from {@code since} on whose time has come. */
    private List<Planned> plannedSince(UUID sessionId, Instant since, Instant now) {
        return planned.findBySessionIdAndCanceledAtIsNullAndStartsAtBetween(sessionId, since,
                        now.plus(PastSessionGroups.AROUND)).stream()
                .map(p -> new Planned(p.getStartsAt(), p.endsAt(), p.getNote()))
                .toList();
    }

    /**
     * A past session as the GM has it, with when the players first saw each fight that started in it: maybe after the
     * last of what happened in it, which is by the fights' starts.
     */
    private record Whole(Group group, Set<Instant> firstSeen) {

        boolean holds(Instant at) {
            return PastSessions.holds(group, at) || firstSeen.contains(at);
        }
    }

    private static List<Whole> wholes(List<Planned> plannedSessions, List<Happened> all,
                                      List<FightLogRepository.Fight> fought) {
        return PastSessionGroups.group(plannedSessions, all).stream()
                .map(g -> new Whole(g, fought.stream().filter(f -> f.seen() && holds(g, f.startedAt()))
                        .map(FightLogRepository.Fight::seenFrom).collect(Collectors.toSet())))
                .toList();
    }

    /** The session as the GM has it, among {@code gms}, that the viewer's is (part of). */
    private static @Nullable Whole whole(Group seen, List<Whole> gms) {
        return gms.stream().filter(g -> g.holds(seen.from())).findFirst().orElse(null);
    }

    private static boolean holds(Group group, Instant at) {
        return !at.isBefore(group.from()) && at.isBefore(group.to());
    }

    /**
     * What a recap of the GM's past session with {@code start} in it (its start, or what this gave before) is dated by,
     * which its readers get: the planned start, or else when the first thing all players saw of it happened. {@code
     * start} itself when they saw nothing of it, or there is no such session: kept so, a recap stays on the GM's
     * session, and players get another time for it ({@link #recapDates}).
     */
    @Transactional(readOnly = true)
    public Instant recapDate(UUID sessionId, Instant start) {
        RecapDates dates = recapDates(sessionId);
        Instant seen = dates.seen(start);
        return seen == null ? start : seen;
    }

    /**
     * When the players had each of the campaign's past sessions, for dating its recaps as they get them, read once for
     * all of them: {@link RecapDates#seen}.
     */
    @Transactional(readOnly = true)
    public @NonNull RecapDates recapDates(UUID sessionId) {
        Instant now = Instant.now();
        Instant since = now.minus(keep);
        List<Happened> all = new ArrayList<>();
        List<Instant> shown = new ArrayList<>();
        rolls.marks(sessionId, since).forEach(m -> {
            all.add(new Happened(m.at(), false));
            if (!m.hidden()) {
                shown.add(m.at());
            }
        });
        List<FightLogRepository.Fight> fought = fights.fights(sessionId, since, null);
        fought.forEach(f -> all.add(new Happened(f.startedAt(), true)));
        return new RecapDates(wholes(plannedSince(sessionId, since, now), all, fought), shown);
    }

    /**
     * The campaign's past sessions as the GM has them, and when what all players saw of them happened: what tells
     * which of them a recap is of, and what it is dated by for the players.
     */
    public static final class RecapDates {

        private final List<Whole> gms;
        private final List<Instant> shown;

        private RecapDates(List<Whole> gms, List<Instant> shown) {
            this.gms = gms;
            this.shown = shown;
        }

        /**
         * What the players have of when the GM's past session with {@code start} in it (its start, or what {@link
         * PastSessions#recapDate} gave before) was: the planned start, or else when the first thing all players saw of
         * it happened. Null when they saw nothing of it, or there is no such session (any more): its time is the GM's
         * alone then.
         */
        public @Nullable Instant seen(Instant start) {
            // Dated before by a fight first seen later, maybe within the next session: that fight's own comes first
            Whole whole = gms.stream().filter(g -> g.firstSeen().contains(start)).findFirst()
                    .or(() -> gms.stream().filter(g -> holds(g.group(), start)).findFirst()).orElse(null);
            return whole == null ? null : seen(whole);
        }

        /** What the players have of when the GM's past session was (see {@link #seen(Instant)}). */
        private @Nullable Instant seen(Whole whole) {
            return whole.group().planned() != null ? whole.group().start()
                    : Stream.concat(shown.stream().filter(at -> holds(whole.group(), at)), whole.firstSeen().stream())
                            .min(Comparator.naturalOrder()).orElse(null);
        }
    }

    /**
     * The viewer's past session, with the latest recap of it or of the {@code whole} session it is part of, and when the
     * players had it ({@code playersStart}).
     */
    private static @NonNull PastSessionDto dto(Group group, @Nullable Whole whole, @Nullable Instant playersStart,
                                               List<Handout> recaps) {
        UUID recap = recaps.stream()
                .filter(h -> holds(group, h.getRecapOf()) || whole != null && whole.holds(h.getRecapOf()))
                .map(Handout::getId)
                .findFirst().orElse(null);
        List<Happened> happened = group.happened();
        return new PastSessionDto(group.from(), group.to(), group.start(), group.planned() != null,
                group.planned() == null ? null : group.planned().note(),
                happened.isEmpty() ? null : happened.getFirst().at(),
                happened.isEmpty() ? null : happened.getLast().at(),
                (int) group.rolls(), (int) group.fights(), recap, playersStart);
    }

    /**
     * The log of the past session from {@code from} up to {@code to} as the viewer may see it: its rolls, and the
     * fights that started in it with their lines, the first {@link #MAX_FIGHT_LINES}. A player gets the fights the
     * players saw a line of, from the first such line to the last, for they may not know of what came before or after
     * (on a map hidden from them), the map named only when they can see it now.
     */
    @Transactional(readOnly = true)
    public @NonNull PastSessionLogDto log(ParticipantPrincipal actor, UUID sessionId, Instant from, Instant to) {
        Authorization.requireMember(actor, sessionId);
        requireSpan(from, to);
        List<RollDto> seen = rolls.between(sessionId, from, to, actor.isGm() ? null : actor.participantId(),
                        MAX_LOG_BYTES_EACH, MAX_LOG_BYTES).stream()
                .map(r -> RollSize.shortened(r, DiceRolls.MAX_IN_LINE))
                .filter(r -> DiceRolls.visible(r, actor, false))
                .toList();
        List<FightLogRepository.Fight> inIt = fightsIn(actor, sessionId, from, to);
        Map<UUID, List<PastSessionLogDto.Line>> linesByFight = new LinkedHashMap<>();
        for (FightLogRepository.Line line : fights.lines(inIt.stream().map(FightLogRepository.Fight::id).toList(),
                actor.isGm(), MAX_FIGHT_LINES)) {
            linesByFight.computeIfAbsent(line.fightId(), _ -> new ArrayList<>())
                    .add(new PastSessionLogDto.Line(line.line().at(), line.line().round(), line.line().text(),
                            line.line().gmOnly()));
        }
        Map<UUID, GameMap> byId = maps.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(GameMap::getId, Function.identity()));
        List<PastSessionLogDto.Fight> seenFights = new ArrayList<>();
        for (FightLogRepository.Fight fight : inIt) {
            List<PastSessionLogDto.Line> lines = linesByFight.getOrDefault(fight.id(), List.of());
            GameMap map = byId.get(fight.mapId());
            boolean shown = map != null && map.isRevealed();
            String name = map == null || !actor.isGm() && !shown ? null : map.getName();
            seenFights.add(new PastSessionLogDto.Fight(fight.id(), name, shown, startedAt(fight, actor),
                    endedAt(fight, actor, shown), lines));
        }
        return new PastSessionLogDto(seen, seenFights);
    }

    /**
     * GM: deletes the log of the past session from {@code from} up to {@code to}: its rolls, and the fights that started
     * in it but the one going on. A recap stays. Undo ({@link #restore}) puts them back for a while.
     *
     * @throws org.springframework.web.server.ResponseStatusException 503 when the latest of the log cannot be written
     *                                                                now, as it would come back once it was
     */
    @Transactional(readOnly = true)
    public @NonNull DeletedLogDto delete(ParticipantPrincipal actor, UUID sessionId, DeleteLogRequest request) {
        Authorization.requireGm(actor, sessionId);
        requireSpan(request.from(), request.to());
        if (!state.sendAllLogs(sessionId)) {
            throw Errors.unavailable("The log is still being saved. Try again in a moment");
        }
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        Map<UUID, GameMap> byId = maps.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(GameMap::getId, Function.identity()));
        List<UUID> over = fightsIn(actor, sessionId, request.from(), request.to()).stream()
                .filter(f -> f.endedAt() != null || !going(byId.get(f.mapId())))
                .map(FightLogRepository.Fight::id)
                .toList();
        int rollCount = rolls.delete(sessionId, request.from(), request.to(), now);
        int fightCount = fights.delete(sessionId, over, now);
        changed(sessionId);
        return new DeletedLogDto(now, rollCount, fightCount);
    }

    /**
     * GM: puts back the log deleted at the request's time, while it is still kept.
     *
     * @throws org.springframework.web.server.ResponseStatusException 404 when there is nothing (any more) to put back
     */
    public void restore(ParticipantPrincipal actor, UUID sessionId, RestoreLogRequest request) {
        Authorization.requireGm(actor, sessionId);
        Instant now = Instant.now();
        if (request.deletedAt() == null || request.deletedAt().isBefore(now.minus(undoKeep))
                || request.deletedAt().isAfter(now.plus(CLOCK_MARGIN))) {
            throw Errors.notFound("It is too late to put that log back");
        }
        int back = rolls.restore(sessionId, request.deletedAt()) + fights.restore(sessionId, request.deletedAt());
        if (back == 0) {
            throw Errors.notFound("It is too late to put that log back");
        }
        changed(sessionId);
    }

    /** Removes for good what is older than a year, and what was deleted too long ago to be put back. */
    @Scheduled(fixedDelay = 600_000, initialDelay = 60_000)
    public void purge() {
        try {
            purge(Instant.now());
        } catch (RuntimeException e) {
            log.warn("Could not remove old logs: {}", e.getClass().getSimpleName());
        }
    }

    /** {@link #purge()} as at {@code now}. */
    void purge(Instant now) {
        int gone = rolls.purge(now.minus(keep), now.minus(undoKeep)) + fights.purge(now.minus(keep), now.minus(undoKeep));
        if (gone > 0) {
            log.info("Removed {} old or deleted rolls and fights", gone);
        }
    }

    /**
     * The campaign's fights that started from {@code from} up to {@code to} for the viewer (see {@link #startedAt}); a
     * player's only those the players saw a line of.
     */
    private @NonNull List<FightLogRepository.Fight> fightsIn(ParticipantPrincipal viewer, UUID sessionId,
                                                             Instant from, Instant to) {
        // One a player saw from some time in the span on may have started before it.
        Instant since = viewer.isGm() ? from : Instant.now().minus(keep);
        // One a player saw before the span's end began before it too, give or take the clock; asking for none later
        // leaves room for the span's own among the most that are read
        return fights.fights(sessionId, since, viewer.isGm() ? to : to.plus(CLOCK_MARGIN)).stream()
                .filter(f -> viewer.isGm() || f.seen())
                .filter(f -> !startedAt(f, viewer).isBefore(from) && startedAt(f, viewer).isBefore(to))
                .toList();
    }

    /** When the fight started for the viewer: for a player, with the first line the players got of it. */
    private static Instant startedAt(FightLogRepository.Fight fight, ParticipantPrincipal viewer) {
        return viewer.isGm() ? fight.startedAt() : fight.seenFrom();
    }

    /**
     * When the fight ended for the viewer (null: it goes on): for a player, with the last line the players got of it,
     * once it is over or its map is not {@code shown} to them.
     */
    private static @Nullable Instant endedAt(FightLogRepository.Fight fight, ParticipantPrincipal viewer,
                                             boolean shown) {
        return viewer.isGm() || fight.endedAt() == null && shown ? fight.endedAt() : fight.seenTo();
    }

    /** Whether a fight is going on on the map (none when the map is gone). */
    private static boolean going(@Nullable GameMap map) {
        return map != null && map.getCombat() != null;
    }

    /** Everybody's dice log and past sessions are read again. */
    private void changed(UUID sessionId) {
        diceRolls.forget(sessionId);
        events.publishEvent(new LogsChanged(sessionId));
    }

    private static void requireSpan(Instant from, Instant to) {
        if (from == null || to == null || !from.isBefore(to)) {
            throw Errors.badRequest("Give a time span: from before to");
        }
        if (from.isBefore(Instant.EPOCH) || to.isAfter(LATEST)) {
            throw Errors.badRequest("Give a time span from 1970 to 9999");
        }
    }
}
