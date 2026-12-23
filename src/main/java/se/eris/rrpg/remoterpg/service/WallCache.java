package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallStop;
import se.eris.rrpg.remoterpg.dto.WallDto;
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

    public WallCache(PlayState state) {
        super(state, Kinds.WALL, Comparator.comparing(Wall::getCreatedAt).thenComparing(Wall::getId), WallDto::from);
    }

    /** The lines of all the walls of a map, open doors too, in the order they were drawn. */
    public List<Segment> lines(UUID sessionId, UUID mapId) {
        return view(sessionId, mapId, "lines", walls -> walls.stream().map(Wall::segment).toList(), List.of());
    }

    /** The lines of the walls of a map that stop tokens (see {@link WallStop#stopping}), in the order they were drawn. */
    public List<Segment> stopping(UUID sessionId, UUID mapId) {
        return view(sessionId, mapId, "stopping", WallStop::stopping, List.of());
    }
}
