package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;

/** A campaign's walls, by map in the order they were drawn, for the board's snapshot and the fog. */
@Service
public class WallCache extends MapItemsCache<Wall, WallDto> {

    public WallCache(PlayState state) {
        super(state, Kinds.WALL, Comparator.comparing(Wall::getCreatedAt).thenComparing(Wall::getId), WallDto::from);
    }
}
