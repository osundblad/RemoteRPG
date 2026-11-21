package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The hit locations of each campaign's tables (see {@link PlayRepository}). */
@Repository
public class HitLocationRepository extends PlayRepository<HitLocation> {

    private static final Comparator<HitLocation> SORTED = Comparator.comparingInt(HitLocation::getSortOrder)
            .thenComparing(HitLocation::getId);

    public HitLocationRepository(PlayState state) {
        super(state, Kinds.HIT_LOCATION);
    }

    public List<HitLocation> findBySessionIdOrderBySortOrder(UUID sessionId) {
        return inCampaign(sessionId, SORTED);
    }

    public List<HitLocation> findByTableIdOrderBySortOrder(UUID tableId) {
        UUID campaignId = state.campaignOf(Kinds.HIT_LOCATION_TABLE, tableId);
        return where(inCampaign(campaignId, SORTED), l -> tableId.equals(l.getTableId()));
    }
}
