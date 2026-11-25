package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;

/**
 * A campaign's floors, by map from the bottom of the stack up, for the board's snapshot and for what the fog shows or
 * hides of them. Their corners are read once; the arrays are shared by every reader and never written to.
 */
@Service
public class FloorCache extends MapItemsCache<MapFloor, FloorDto> {

    public FloorCache(PlayState state) {
        super(state, Kinds.MAP_FLOOR, Comparator.comparingInt(MapFloor::getStackOrder)
                .thenComparing(MapFloor::getCreatedAt).thenComparing(MapFloor::getId), FloorDto::from);
    }
}
