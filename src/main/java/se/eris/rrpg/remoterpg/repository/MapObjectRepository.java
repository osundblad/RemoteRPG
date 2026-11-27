package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The objects on the campaigns' maps (see {@link MapPlayRepository}). */
@Repository
public class MapObjectRepository extends MapPlayRepository<MapObject> {

    /** Bottom first, as the board stacks them. */
    private static final Comparator<MapObject> STACKED = stacked(MapObject::getStackOrder, MapObject::getCreatedAt,
            MapObject::getId);

    public MapObjectRepository(PlayState state) {
        super(state, Kinds.MAP_OBJECT);
    }

    public List<MapObject> findByMapIdOrderByStackOrderAscCreatedAtAsc(UUID mapId) {
        return onMap(mapId, STACKED);
    }

    /** The highest stack order on the map; 0 with no objects. */
    public int maxStackOrder(UUID mapId) {
        return onMap(mapId, STACKED).stream().mapToInt(MapObject::getStackOrder).max().orElse(0);
    }
}
