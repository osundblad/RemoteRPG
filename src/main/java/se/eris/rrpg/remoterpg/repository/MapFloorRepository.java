package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The floors on the campaigns' maps (see {@link MapPlayRepository}). */
@Repository
public class MapFloorRepository extends MapPlayRepository<MapFloor> {

    /** Bottom first, as the board stacks them. */
    private static final Comparator<MapFloor> STACKED = stacked(MapFloor::getStackOrder, MapFloor::getCreatedAt,
            MapFloor::getId);

    public MapFloorRepository(PlayState state) {
        super(state, Kinds.MAP_FLOOR);
    }

    public List<MapFloor> findByMapIdStacked(UUID mapId) {
        return onMap(mapId, STACKED);
    }

    /** How many of the campaign's floors, on any of its maps, have this picture as their texture. */
    public long countByImageId(UUID sessionId, UUID imageId) {
        return inCampaign(sessionId, STACKED).stream().filter(f -> imageId.equals(f.getImageId())).count();
    }

    /** The highest stack order on the map; 0 with no floors. */
    public int maxStackOrder(UUID mapId) {
        return onMap(mapId, STACKED).stream().mapToInt(MapFloor::getStackOrder).max().orElse(0);
    }
}
