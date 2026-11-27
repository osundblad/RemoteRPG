package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.CampaignGear;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

/** The gear of each campaign (see {@link SortedPlayRepository}). */
@Repository
public class CampaignGearRepository extends SortedPlayRepository<CampaignGear> {

    public CampaignGearRepository(PlayState state) {
        super(state, Kinds.CAMPAIGN_GEAR, CampaignGear::getSortOrder);
    }
}
