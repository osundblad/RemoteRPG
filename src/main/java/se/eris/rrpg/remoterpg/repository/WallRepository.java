package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The walls, doors and windows of the campaigns' maps (see {@link MapPlayRepository}). */
@Repository
public class WallRepository extends MapPlayRepository<Wall> {

    private static final Comparator<Wall> MADE = made(Wall::getCreatedAt, Wall::getId);

    public WallRepository(PlayState state) {
        super(state, Kinds.WALL);
    }

    public List<Wall> findByMapIdOrderByCreatedAt(UUID mapId) {
        return onMap(mapId, MADE);
    }

    /** The walls an object brought with it. */
    public List<Wall> findByObjectIdOrderByCreatedAt(UUID objectId) {
        UUID campaignId = state.campaignOf(Kinds.MAP_OBJECT, objectId);
        return sortedWhere(allInCampaign(campaignId), w -> objectId.equals(w.getObjectId()), MADE);
    }
}
