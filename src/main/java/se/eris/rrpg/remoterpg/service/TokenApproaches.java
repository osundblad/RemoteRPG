package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.WallStop;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Where each token whose center is on a wall's line came from, so that a wall that stops tokens lets it leave only to
 * that side (see {@link WallStop}): a door closed on a token in the doorway never lets it through. Only tokens that
 * stand on a wall are kept, each with the spot it was kept for, so a token put somewhere else without a move (a new
 * grid, say) finds nothing. Kept in this server's memory only (see "One instance" in CLAUDE.md): after a restart it is
 * not known where any token came from, and a token on a wall that stops it may leave to neither side until the GM moves
 * it or opens the door.
 */
@Component
public class TokenApproaches {

    /** Where a token standing at {@code at} came from. */
    private record Approach(BoardPoint at, BoardPoint cameFrom) {
    }

    private final ConcurrentMap<UUID, Approach> approaches = new ConcurrentHashMap<>();

    /** Where the token, standing at {@code at}, came from; null when that is not known (or it is on no wall). */
    public @Nullable BoardPoint cameFrom(UUID tokenId, BoardPoint at) {
        Approach approach = approaches.get(tokenId);
        return approach != null && approach.at().equals(at) ? approach.cameFrom() : null;
    }

    /**
     * The token went from {@code from} to {@code to} on a map with {@code walls} (all of them, open doors too): where it
     * came from is kept while it stands on one of them (see {@link WallStop#cameFrom}).
     */
    public void moved(UUID tokenId, BoardPoint from, BoardPoint to, List<Segment> walls) {
        BoardPoint cameFrom = WallStop.cameFrom(cameFrom(tokenId, from), from, to, walls);
        if (cameFrom == null) {
            approaches.remove(tokenId);
        } else {
            approaches.put(tokenId, new Approach(to, cameFrom));
        }
    }

    /** Forgets the token, which is gone. */
    public void forget(UUID tokenId) {
        approaches.remove(tokenId);
    }

    /** How many tokens are kept, for tests. */
    int kept() {
        return approaches.size();
    }
}
