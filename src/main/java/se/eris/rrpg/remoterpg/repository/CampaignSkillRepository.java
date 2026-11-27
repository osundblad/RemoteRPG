package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.CampaignSkill;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

/** The skills of each campaign's sheets (see {@link SortedPlayRepository}). */
@Repository
public class CampaignSkillRepository extends SortedPlayRepository<CampaignSkill> {

    public CampaignSkillRepository(PlayState state) {
        super(state, Kinds.CAMPAIGN_SKILL, CampaignSkill::getSortOrder);
    }
}
