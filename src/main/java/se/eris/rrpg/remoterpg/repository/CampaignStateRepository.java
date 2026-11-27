package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

/** The states tokens can be in, of each campaign (see {@link SortedPlayRepository}). */
@Repository
public class CampaignStateRepository extends SortedPlayRepository<CampaignState> {

    public CampaignStateRepository(PlayState state) {
        super(state, Kinds.CAMPAIGN_STATE, CampaignState::getSortOrder);
    }
}
