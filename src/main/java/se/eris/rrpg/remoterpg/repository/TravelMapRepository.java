package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

/** What is on the campaigns' travel maps, by map id (see {@link PlayRepository}). */
@Repository
public class TravelMapRepository extends PlayRepository<TravelMap> {

    public TravelMapRepository(PlayState state) {
        super(state, Kinds.TRAVEL_MAP);
    }
}
