package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

/** The stats of each campaign's sheets (see {@link SortedPlayRepository}). */
@Repository
public class CampaignStatRepository extends SortedPlayRepository<CampaignStat> {

    public CampaignStatRepository(PlayState state) {
        super(state, Kinds.CAMPAIGN_STAT, CampaignStat::getSortOrder);
    }
}
