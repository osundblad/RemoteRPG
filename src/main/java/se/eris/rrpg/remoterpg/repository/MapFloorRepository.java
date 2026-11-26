package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** The floors on the campaigns' maps (see {@link PlayRepository}). */
@Repository
public class MapFloorRepository extends PlayRepository<MapFloor> {

    /** Bottom first, as the board stacks them. */
    private static final Comparator<MapFloor> STACKED = Comparator.comparingInt(MapFloor::getStackOrder)
            .thenComparing(MapFloor::getCreatedAt).thenComparing(MapFloor::getId);

    public MapFloorRepository(PlayState state) {
        super(state, Kinds.MAP_FLOOR);
    }

    public List<MapFloor> findByMapIdStacked(UUID mapId) {
        return onMap(mapId, STACKED);
    }

    public Optional<MapFloor> findByIdAndMapId(UUID id, UUID mapId) {
        return onMap(id, mapId, MapFloor::getMapId);
    }

    public long countByMapId(UUID mapId) {
        return countOnMap(mapId);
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
