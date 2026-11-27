package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

/** The hit location tables of each campaign (see {@link SortedPlayRepository}). */
@Repository
public class HitLocationTableRepository extends SortedPlayRepository<HitLocationTable> {

    public HitLocationTableRepository(PlayState state) {
        super(state, Kinds.HIT_LOCATION_TABLE, HitLocationTable::getSortOrder);
    }
}
