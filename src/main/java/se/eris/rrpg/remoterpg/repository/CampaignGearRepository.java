package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.CampaignGear;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The gear of each campaign (see {@link PlayRepository}). */
@Repository
public class CampaignGearRepository extends PlayRepository<CampaignGear> {

    private static final Comparator<CampaignGear> SORTED = Comparator.comparingInt(CampaignGear::getSortOrder)
            .thenComparing(CampaignGear::getId);

    public CampaignGearRepository(PlayState state) {
        super(state, Kinds.CAMPAIGN_GEAR);
    }

    public List<CampaignGear> findBySessionIdOrderBySortOrder(UUID sessionId) {
        return inCampaign(sessionId, SORTED);
    }
}
