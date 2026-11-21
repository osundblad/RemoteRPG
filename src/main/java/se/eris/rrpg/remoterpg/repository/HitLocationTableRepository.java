package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The hit location tables of each campaign (see {@link PlayRepository}). */
@Repository
public class HitLocationTableRepository extends PlayRepository<HitLocationTable> {

    private static final Comparator<HitLocationTable> SORTED = Comparator.comparingInt(HitLocationTable::getSortOrder)
            .thenComparing(HitLocationTable::getId);

    public HitLocationTableRepository(PlayState state) {
        super(state, Kinds.HIT_LOCATION_TABLE);
    }

    public List<HitLocationTable> findBySessionIdOrderBySortOrder(UUID sessionId) {
        return inCampaign(sessionId, SORTED);
    }
}
