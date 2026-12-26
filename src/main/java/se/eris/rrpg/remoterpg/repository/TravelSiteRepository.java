package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.TravelSite;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The places on the campaigns' travel maps (see {@link MapPlayRepository}). */
@Repository
public class TravelSiteRepository extends MapPlayRepository<TravelSite> {

    private static final Comparator<TravelSite> MADE = made(TravelSite::getCreatedAt, TravelSite::getId);

    public TravelSiteRepository(PlayState state) {
        super(state, Kinds.TRAVEL_SITE);
    }

    public List<TravelSite> findByMapIdOrderByCreatedAt(UUID mapId) {
        return onMap(mapId, MADE);
    }
}
