package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.Rows.TravelMapRow;

import java.util.Set;
import java.util.UUID;

/** What is on the campaigns' travel maps, by map id (see {@link PlayRepository}). */
@Repository
public class TravelMapRepository extends PlayRepository<TravelMap> {

    public TravelMapRepository(PlayState state) {
        super(state, Kinds.TRAVEL_MAP);
    }

    /**
     * Whether a travel map of the campaign is painted over the picture. Asked for every picture a player loads, so the
     * maps' rows are looked at, rather than copies of all their land.
     */
    public boolean isPaintedOver(UUID sessionId, UUID imageId) {
        CampaignRows rows = state.current(sessionId, Set.of(kind));
        return rows != null && rows.all(kind).anyMatch(stored -> imageId.equals(((TravelMapRow) stored.row()).pictureId()));
    }
}
