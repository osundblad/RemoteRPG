package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * A campaign's past sessions (see {@link PastSessionGroups}): their rolls and fights as kept for {@link #keep} (a year),
 * read back by everybody as they may see them, and deleted by the GM, who may put them back for {@link #undoKeep}
 * (Undo). Rolls and fights older than a year, and those deleted longer ago than that, are removed for good every few
 * minutes.
 */
@Service
public class PastSessions {

    private static final Logger log = LoggerFactory.getLogger(PastSessions.class);

    private final DiceRollLogRepository rolls;
    private final FightLogRepository fights;
    private final PlannedSessionRepository planned;
    private final GameMapRepository maps;
    private final HandoutRepository handouts;
    private final DiceRolls diceRolls;
    private final ApplicationEventPublisher events;
    private final Duration keep;
    private final Duration undoKeep;

    public PastSessions(DiceRollLogRepository rolls, FightLogRepository fights, PlannedSessionRepository planned,
                        GameMapRepository maps, HandoutRepository handouts, DiceRolls diceRolls,
                        ApplicationEventPublisher events, @Value("${rrpg.logs.keep:365d}") Duration keep,
                        @Value("${rrpg.undo.keep:30m}") Duration undoKeep) {
        this.rolls = rolls;
        this.fights = fights;
        this.planned = planned;
        this.maps = maps;
        this.handouts = handouts;
        this.diceRolls = diceRolls;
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
        rolls.marks(sessionId, since).stream()
                .filter(m -> !m.hidden() || actor.isGm()
                        || !m.gmsOwn() && actor.participantId().equals(m.participantId()))
                .forEach(m -> happened.add(new Happened(m.at(), false)));
        fights.fights(sessionId, since).stream()
                .filter(f -> actor.isGm() || f.seen())
                .forEach(f -> happened.add(new Happened(f.startedAt(), true)));
        List<Planned> plannedSessions = planned
                .findBySessionIdAndCanceledAtIsNullAndStartsAtBetween(sessionId, since,
                        now.plus(PastSessionGroups.AROUND)).stream()
                .map(p -> new Planned(p.getStartsAt(), p.endsAt(), p.getNote()))
                .toList();
        List<Handout> recaps = handouts.findBySessionId(sessionId).stream()
                .filter(Handout::isRecap)
                .filter(h -> actor.isGm() || h.isFor(actor.participantId()))
                .sorted(Comparator.comparing(Handout::getCreatedAt).reversed())
                .toList();
        return PastSessionGroups.group(plannedSessions, happened).stream()
                .map(g -> dto(g, recaps))
                .toList();
    }

    private static @NonNull PastSessionDto dto(Group group, List<Handout> recaps) {
        UUID recap = recaps.stream()
                .filter(h -> !h.getRecapOf().isBefore(group.from()) && h.getRecapOf().isBefore(group.to()))
                .map(Handout::getId)
                .findFirst().orElse(null);
        List<Happened> happened = group.happened();
        return new PastSessionDto(group.from(), group.to(), group.start(), group.planned() != null,
                group.planned() == null ? null : group.planned().note(),
                happened.isEmpty() ? null : happened.getFirst().at(),
                happened.isEmpty() ? null : happened.getLast().at(),
                (int) group.rolls(), (int) group.fights(), recap);
    }

    /**
     * The log of the past session from {@code from} up to {@code to} as the viewer may see it: its rolls, and the
     * fights that started in it with all their lines. A player gets the fights the players saw a line of, the map named
     * only when they can see it now.
     */
    @Transactional(readOnly = true)
    public @NonNull PastSessionLogDto log(ParticipantPrincipal actor, UUID sessionId, Instant from, Instant to) {
        Authorization.requireMember(actor, sessionId);
        requireSpan(from, to);
        List<RollDto> seen = rolls.between(sessionId, from, to).stream()
                .filter(r -> DiceRolls.visible(r, actor, false))
                .toList();
        Map<UUID, List<PastSessionLogDto.Line>> linesByFight = new LinkedHashMap<>();
        for (FightLogRepository.Line line : fights.lines(sessionId, from, to)) {
            if (actor.isGm() || !line.line().gmOnly()) {
                linesByFight.computeIfAbsent(line.fightId(), _ -> new ArrayList<>())
                        .add(new PastSessionLogDto.Line(line.line().at(), line.line().round(), line.line().text(),
                                line.line().gmOnly()));
            }
        }
        Map<UUID, GameMap> byId = maps.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(GameMap::getId, Function.identity()));
        List<PastSessionLogDto.Fight> seenFights = new ArrayList<>();
        for (FightLogRepository.Fight fight : fightsIn(sessionId, from, to)) {
            List<PastSessionLogDto.Line> lines = linesByFight.getOrDefault(fight.id(), List.of());
            if (!actor.isGm() && lines.isEmpty()) {
                continue;
            }
            GameMap map = byId.get(fight.mapId());
            boolean shown = map != null && map.isRevealed();
            String name = map == null || !actor.isGm() && !shown ? null : map.getName();
            seenFights.add(new PastSessionLogDto.Fight(fight.id(), name, shown, fight.startedAt(), fight.endedAt(),
                    lines));
        }
        return new PastSessionLogDto(seen, seenFights);
    }

    /**
     * GM: deletes the log of the past session from {@code from} up to {@code to}: its rolls, and the fights that started
     * in it but the one going on. A recap stays. Undo ({@link #restore}) puts them back for a while.
     */
    @Transactional(readOnly = true)
    public @NonNull DeletedLogDto delete(ParticipantPrincipal actor, UUID sessionId, DeleteLogRequest request) {
        Authorization.requireGm(actor, sessionId);
        requireSpan(request.from(), request.to());
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        Map<UUID, GameMap> byId = maps.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(GameMap::getId, Function.identity()));
        List<UUID> over = fightsIn(sessionId, request.from(), request.to()).stream()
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
        if (request.deletedAt() == null || request.deletedAt().isBefore(Instant.now().minus(undoKeep))) {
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

    /** The campaign's fights that started from {@code from} up to {@code to}. */
    private @NonNull List<FightLogRepository.Fight> fightsIn(UUID sessionId, Instant from, Instant to) {
        return fights.fights(sessionId, from).stream().filter(f -> f.startedAt().isBefore(to)).toList();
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
    }
}
