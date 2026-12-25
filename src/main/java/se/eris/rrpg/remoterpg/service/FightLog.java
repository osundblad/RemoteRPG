package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;
import se.eris.rrpg.remoterpg.repository.FightLogRepository;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicIntegerArray;
import java.util.function.LongSupplier;

/**
 * The logs of the fights (rounds, turns, holds, waits, who joined or left, states that ran out). Every fight and its
 * lines are kept in the database for a year (see {@link FightLogRepository}), written with the campaign's next save,
 * where the past sessions are read from; the last {@link #MAX_LINES} lines of each fight going on are in memory too, by
 * map, read back from the database after a restart, or once all of them took more than {@link #MAX_BYTES} and it was the
 * one used longest ago. A fight's log starts empty, and the board's is gone once the fight ends.
 * <p>
 * A campaign keeps {@value #KEPT_AT_ONCE} lines in the database at once, and one more each {@value #KEPT_INTERVAL_MS} ms
 * after that, the start of a fight counted as one: far more than is played. What the players do makes at most half of
 * them. Those over that are on the board only.
 */
@Component
public class FightLog {

    /** The most lines the board shows of a fight's log; the oldest go first. */
    static final int MAX_LINES = 200;
    /** About how many bytes the boards' logs of all maps may take. */
    static final long MAX_BYTES = 32_000_000;
    /** How many lines a campaign keeps in the database at once. */
    static final int KEPT_AT_ONCE = 10_000;
    /** How long it takes, in milliseconds, before one more is kept: 2,000 a day. */
    static final long KEPT_INTERVAL_MS = 43_200;

    private final FightLogRepository kept;
    private final Map<UUID, Going> byMap = new ConcurrentHashMap<>();
    /**
     * How many logs were let go of, of the maps of each stripe: changed in the map's own step of {@link #byMap}, so
     * that whoever reads one from the database can tell that there was another meanwhile.
     */
    private final AtomicIntegerArray letGo = new AtomicIntegerArray(256);
    /** How many times a map's fight is read while others may change it meanwhile (see {@link #going}). */
    private static final int MOST_READS = 3;
    private final KeptSizes sizes;
    /** How many lines each campaign may still keep, and how many of what its players do. */
    private final Pace pace;
    private final Pace playersPace;

    @Autowired
    public FightLog(FightLogRepository kept) {
        this(kept, MAX_BYTES, System::currentTimeMillis);
    }

    FightLog(FightLogRepository kept, long maxBytes, LongSupplier clock) {
        this.kept = kept;
        this.sizes = new KeptSizes(maxBytes);
        this.pace = new Pace(KEPT_AT_ONCE, KEPT_INTERVAL_MS, clock);
        this.playersPace = new Pace(KEPT_AT_ONCE / 2, 2 * KEPT_INTERVAL_MS, clock);
    }

    /**
     * A fight going on on a map: its id in the database (null: none is kept there) and its latest lines; and whether
     * the database may have another going on there, whose end was not kept, or that waited to be written as it was
     * read.
     */
    private record Going(@Nullable UUID fightId, Deque<CombatLogLine> lines, boolean another) {
    }

    /** A fight starts on the map: its log starts empty. */
    void start(UUID sessionId, UUID mapId, Instant at) {
        byMap.put(mapId, started(sessionId, mapId, at, new ArrayDeque<>(), false));
        used(mapId, 0);
    }

    /**
     * A fight that starts, with these lines. Any other the map has going on ends (one the server never saw end, as the
     * map was deleted mid-fight or the server stopped). {@code byPlayer}: a player did what has it kept from here on.
     */
    private Going started(UUID sessionId, UUID mapId, Instant at, Deque<CombatLogLine> lines, boolean byPlayer) {
        boolean another = !ended(sessionId, mapId, at);
        return new Going(mayKeep(sessionId, 1, byPlayer) ? kept.start(sessionId, mapId, at) : null, lines, another);
    }

    /** Ends what goes on on the map as the database has it; false when that was not kept. */
    private boolean ended(UUID sessionId, UUID mapId, Instant at) {
        Going going = byMap.get(mapId);
        if (going == null || going.another()) {
            return kept.endAny(sessionId, mapId, at);
        }
        return going.fightId() == null || kept.end(sessionId, going.fightId(), at);
    }

    /** The fight on the campaign's map ends: the board's log is gone, the kept one stays. */
    void end(UUID sessionId, UUID mapId, Instant at) {
        boolean another = !ended(sessionId, mapId, at);
        // No fight, as memory knows without asking the database, where this end may not be written yet.
        byMap.put(mapId, new Going(null, new ArrayDeque<>(), another));
        used(mapId, 0);
    }

    /**
     * Adds lines to the log of the fight on the map. One the log has not seen start (going on since before the logs
     * were kept, or brought back by an undo after it ended), or whose start was not kept as too much waited to be
     * written or the campaign had kept too much, is kept from here on, once there is room. {@code byPlayer}: they are
     * of what a player did.
     */
    void add(UUID sessionId, UUID mapId, List<CombatLogLine> lines, boolean byPlayer) {
        Going going = going(sessionId, mapId);
        if (going.fightId() == null) {
            going = started(sessionId, mapId, lines.getFirst().at(), going.lines(), byPlayer);
            byMap.put(mapId, going);
        }
        if (going.fightId() != null && mayKeep(sessionId, lines.size(), byPlayer)) {
            kept.add(sessionId, going.fightId(), lines);
        }
        Deque<CombatLogLine> log = going.lines();
        long bytes;
        synchronized (log) {
            lines.forEach(log::addLast);
            while (log.size() > MAX_LINES) {
                log.removeFirst();
            }
            bytes = bytes(log);
        }
        used(mapId, bytes);
    }

    /** Whether the campaign may keep this many more lines, which counts them. */
    private boolean mayKeep(UUID sessionId, int lines, boolean byPlayer) {
        return (!byPlayer || playersPace.allow(sessionId, lines)) && pace.allow(sessionId, lines);
    }

    /** The map's log is used, and its lines take this much: others are let go of when all of them take too much. */
    private void used(UUID mapId, long bytes) {
        sizes.used(mapId, 300 + bytes).forEach(this::letGo);
    }

    private void letGo(UUID mapId) {
        byMap.computeIfPresent(mapId, (_, _) -> {
            letGo.incrementAndGet(stripe(mapId));
            return null;
        });
    }

    private int stripe(UUID mapId) {
        return Math.floorMod(mapId.hashCode(), letGo.length());
    }

    /** About how many bytes the lines take. */
    private static long bytes(Collection<CombatLogLine> lines) {
        return lines.stream().mapToLong(line -> 100 + 2L * line.text().length()).sum();
    }

    /** Forgets the campaigns that may keep as much as ever again, so there is not an entry for each there has been. */
    @Scheduled(fixedRate = 60_000)
    public void forgetPace() {
        pace.forget();
        playersPace.forget();
    }

    /** The boards' logs of maps that are gone are gone too; the kept ones stay. */
    void forget(Collection<UUID> mapIds) {
        mapIds.forEach(mapId -> {
            sizes.forget(mapId);
            letGo(mapId);
        });
    }

    /** The map's log, oldest first; for the players only {@code all} false leaves out the GM's lines. */
    public @NonNull List<CombatLogLine> lines(UUID sessionId, UUID mapId, boolean all) {
        Deque<CombatLogLine> log = going(sessionId, mapId).lines();
        List<CombatLogLine> lines;
        long bytes;
        synchronized (log) {
            lines = log.stream().filter(l -> all || !l.gmOnly()).toList();
            bytes = bytes(log);
        }
        used(mapId, bytes);
        return lines;
    }

    /**
     * The fight going on on the map as in memory, read from the database the first time it is needed. One put there
     * meanwhile (a fight that starts or ends, or another who read it) is the one that counts; when that was let go of
     * already, what was read may be from before it, and it is read again: {@value #MOST_READS} times at most, and then
     * in the map's own step, in which nobody changes it (nor some other maps, so not at once).
     */
    private Going going(UUID sessionId, UUID mapId) {
        Going there = byMap.get(mapId);
        for (int i = 0; there == null && i < MOST_READS; i++) {
            int before = letGo.get(stripe(mapId));
            Going read = read(sessionId, mapId);
            there = byMap.compute(mapId, (_, now) -> now != null ? now
                    : letGo.get(stripe(mapId)) == before ? read : null);
        }
        return there != null ? there : byMap.computeIfAbsent(mapId, _ -> read(sessionId, mapId));
    }

    /** The fight going on on the map as the database has it. */
    private Going read(UUID sessionId, UUID mapId) {
        FightLogRepository.GoingOn found = kept.going(sessionId, mapId);
        Deque<CombatLogLine> lines = found.fight().map(fight -> new ArrayDeque<>(kept.latest(fight, MAX_LINES)))
                .orElseGet(ArrayDeque::new);
        return new Going(found.fight().orElse(null), lines, !found.sure());
    }
}
