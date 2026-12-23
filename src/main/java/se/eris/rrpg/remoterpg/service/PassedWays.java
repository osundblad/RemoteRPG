package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.dto.TokenDto;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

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
     * campaign's turn. Far more than a party moving at once goes by; a way there is no room for is looked along from
     * fewer spots, and then from none, so only where the PC landed is explored.
     */
    static final int MAX_SPOTS = 400;

    /** The PC as it was when it was put down, and the spots it looked round from on its way there. */
    record Way(TokenDto token, List<BoardPoint> spots) {
    }

    private final ConcurrentMap<UUID, List<Way>> waiting = new ConcurrentHashMap<>();

    /** The PC went straight from each of these spots on the map to the next, and was put down at the last. */
    void add(UUID mapId, TokenDto token, List<BoardPoint> way) {
        waiting.compute(mapId, (_, ways) -> {
            List<Way> all = ways == null ? new ArrayList<>() : ways;
            int room = MAX_SPOTS - all.stream().mapToInt(w -> w.spots().size()).sum();
            List<BoardPoint> spots = spotsAlong(way, room);
            if (!spots.isEmpty()) {
                all.add(new Way(token, spots));
            }
            return all.isEmpty() ? null : all;
        });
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
