package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallStop;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogCalculator;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/**
 * A campaign's walls, by map in the order they were drawn, for the board's snapshot and the fog, and their lines for
 * what stops tokens.
 */
@Service
public class WallCache extends MapItemsCache<Wall, WallDto> {

    /** What a map's {@link #fogMemo} is kept under. */
    private static final String FOG_MEMO = "fog memo";

    public WallCache(PlayState state) {
        super(state, Kinds.WALL, Comparator.comparing(Wall::getCreatedAt).thenComparing(Wall::getId), WallDto::from);
    }

    /** The lines of all the walls of a map, open doors too, in the order they were drawn. */
    public List<Segment> lines(UUID sessionId, UUID mapId) {
        return view(sessionId, mapId, "lines", walls -> walls.stream().flatMap(w -> w.segments().stream()).toList(), List.of());
    }

    /**
     * What the fog has worked out of the map's walls, as the transaction under way sees them: kept until one of them
     * changes, and then made anew (see {@link FogCalculator.Memo}, which also sees to it that it is used with the
     * very walls it was filled with).
     */
    public FogCalculator.Memo fogMemo(UUID sessionId, UUID mapId) {
        return view(sessionId, mapId, FOG_MEMO, _ -> new FogCalculator.Memo(), new FogCalculator.Memo());
    }

    /** As {@link #fogMemo}, of the map's walls as last committed. */
    public FogCalculator.Memo committedFogMemo(UUID sessionId, UUID mapId) {
        return committedView(sessionId, mapId, FOG_MEMO, _ -> new FogCalculator.Memo(), new FogCalculator.Memo());
    }

    /** The lines of the walls of a map that stop tokens (see {@link WallStop#stopping}), in the order they were drawn. */
    public List<Segment> stopping(UUID sessionId, UUID mapId) {
        return view(sessionId, mapId, "stopping", WallStop::stopping, List.of());
    }
}
