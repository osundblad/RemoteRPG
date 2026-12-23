package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.dto.TokenDto;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * The ways PCs went on each map since its fog was last worked out, waiting for the next automatic recalculation to
 * explore along them (see {@link FogService#exploreAlong}). Kept in this server's memory (see "One instance" in
 * CLAUDE.md): what waits when it stops is not explored.
 */
final class PassedWays {

    /** How far apart, in board pixels, a PC looks round on its way: near enough that no doorway is passed unseen. */
    static final double STEP = SQUARE / 2.0;

    /**
     * How many spots at most wait on a map, over all the ways on it: each costs a PC's look round, all of them in the
     * campaign's turn. A hundred squares gone in all, more than a party moving at once goes; a way there is no room for is looked along from
     * fewer spots, and then from none, so only where the PC landed is explored.
     */
    static final int MAX_SPOTS = 200;

    /**
     * How many spots a way counts as besides its own: what is worked out for each way, however short, such as the light
     * on a dark map without the PC's own. So many short ways take no longer than one long.
     */
    static final int WAY_COST = 10;

    /**
     * How many spots a participant's ways may count as at once, {@link #WAY_COST} included, and how many more each
     * second after that: far more than anybody walks PCs, so that nobody keeps the campaign's turn busy by sending long
     * ways over and over. Past it a move goes as before, but only where the PC landed is explored.
     */
    static final int BURST = 400;
    static final int EACH_SECOND = 50;
    private static final long SPOT_MS = 1_000 / EACH_SECOND;
    /**
     * How many milliseconds of the allowance each millisecond of exploring takes, where that is more than the spots do:
     * on a map with very many walls and lights a spot takes far longer than on others, so a participant's ways never
     * keep the campaign waiting for more than a tenth of the time.
     */
    static final long TIMES_TAKEN = 10;

    /** Who moved the PC, the PC as it was when it was put down, and the spots it looked round from on its way there. */
    record Way(UUID participantId, TokenDto token, List<BoardPoint> spots) {

        /** What the way was counted as when it was gone, in milliseconds of the participant's allowance. */
        private long cost() {
            return (WAY_COST + spots.size()) * SPOT_MS;
        }
    }

    private final ConcurrentMap<UUID, List<Way>> waiting = new ConcurrentHashMap<>();
    /** For each participant, when all the spots of their ways will have been paid back, each in {@link #SPOT_MS}. */
    private final ConcurrentMap<UUID, Long> paidAt = new ConcurrentHashMap<>();
    private final LongSupplier clock;

    PassedWays() {
        this(System::currentTimeMillis);
    }

    PassedWays(LongSupplier clock) {
        this.clock = clock;
    }

    /**
     * The PC the participant moved went straight from each of these spots on the map to the next, and was put down at the
     * last.
     */
    void add(UUID mapId, UUID participantId, TokenDto token, List<BoardPoint> way) {
        waiting.compute(mapId, (_, ways) -> {
            List<Way> all = ways == null ? new ArrayList<>() : ways;
            int room = MAX_SPOTS - all.stream().mapToInt(w -> WAY_COST + w.spots().size()).sum() - WAY_COST;
            List<BoardPoint> spots = spotsAlong(way, Math.min(room, allowed(participantId) - WAY_COST));
            if (!spots.isEmpty()) {
                Way gone = new Way(participantId, token, spots);
                charge(participantId, gone.cost());
                all.add(gone);
            }
            return all.isEmpty() ? null : all;
        });
    }

    /** The way took so many nanoseconds to explore: takes more of the participant's allowance when it took long. */
    void took(Way way, long nanos) {
        long more = nanos * TIMES_TAKEN / 1_000_000 - way.cost();
        if (more > 0) {
            charge(way.participantId(), more);
        }
    }

    private void charge(UUID participantId, long ms) {
        long now = clock.getAsLong();
        paidAt.compute(participantId, (_, paid) -> (paid == null ? now : Math.max(paid, now)) + ms);
    }

    /** How many spots the participant's next way may count as. Forgets those whose ways are all paid back. */
    private int allowed(UUID participantId) {
        long now = clock.getAsLong();
        paidAt.values().removeIf(paid -> paid <= now);
        return (int) Math.max(0, BURST - Math.ceilDiv(paidAt.getOrDefault(participantId, now) - now, SPOT_MS));
    }

    /** How many participants are kept, for tests. */
    int kept() {
        return paidAt.size();
    }

    /** The ways waiting on the map, in the order they were gone, which wait no longer. */
    @NonNull List<Way> take(UUID mapId) {
        List<Way> ways = waiting.remove(mapId);
        return ways == null ? List.of() : ways;
    }

    /**
     * Spots along the way, its start first and its end last, {@link #STEP} apart at most, but further where that would
     * be more than {@code most} of them; none when there is no room for both ends.
     */
    static @NonNull List<BoardPoint> spotsAlong(List<BoardPoint> way, int most) {
        double length = 0;
        for (int i = 1; i < way.size(); i++) {
            length += way.get(i - 1).distanceTo(way.get(i));
        }
        if (most < 2 || length == 0) {
            return List.of();
        }
        int steps = (int) Math.min(most - 1, Math.ceil(length / STEP));
        List<BoardPoint> spots = new ArrayList<>();
        spots.add(way.getFirst());
        double gone = 0; // the length of the legs before this one
        int next = 1;
        for (int i = 1; i < way.size(); i++) {
            BoardPoint from = way.get(i - 1);
            double leg = from.distanceTo(way.get(i));
            while (next < steps && length * next / steps <= gone + leg) {
                spots.add(from.towards(way.get(i), (length * next / steps - gone) / leg));
                next++;
            }
            gone += leg;
        }
        spots.add(way.getLast());
        return spots;
    }
}
