package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** The walls, doors and windows of the campaigns' maps (see {@link PlayRepository}). */
@Repository
public class WallRepository extends PlayRepository<Wall> {

    private static final Comparator<Wall> MADE = Comparator.comparing(Wall::getCreatedAt).thenComparing(Wall::getId);

    public WallRepository(PlayState state) {
        super(state, Kinds.WALL);
    }

    public List<Wall> findByMapIdOrderByCreatedAt(UUID mapId) {
        return onMap(mapId, MADE);
    }

    public List<Wall> findBySessionId(UUID sessionId) {
        return inCampaign(sessionId, MADE);
    }

    public Optional<Wall> findByIdAndMapId(UUID id, UUID mapId) {
        return onMap(id, mapId, Wall::getMapId);
    }

    public long countByMapId(UUID mapId) {
        return countOnMap(mapId);
    }

    /** The walls an object brought with it. */
    public List<Wall> findByObjectIdOrderByCreatedAt(UUID objectId) {
        UUID campaignId = state.campaignOf(Kinds.MAP_OBJECT, objectId);
        return where(inCampaign(campaignId, MADE), w -> objectId.equals(w.getObjectId()));
    }
}
