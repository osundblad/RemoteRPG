package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

/** The hit locations of each campaign's tables (see {@link SortedPlayRepository}). */
@Repository
public class HitLocationRepository extends SortedPlayRepository<HitLocation> {

    public HitLocationRepository(PlayState state) {
        super(state, Kinds.HIT_LOCATION, HitLocation::getSortOrder);
    }
}
