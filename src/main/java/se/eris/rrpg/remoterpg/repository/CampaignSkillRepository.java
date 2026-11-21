package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.CampaignSkill;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The skills of each campaign's sheets (see {@link PlayRepository}). */
@Repository
public class CampaignSkillRepository extends PlayRepository<CampaignSkill> {

    private static final Comparator<CampaignSkill> SORTED = Comparator.comparingInt(CampaignSkill::getSortOrder)
            .thenComparing(CampaignSkill::getId);

    public CampaignSkillRepository(PlayState state) {
        super(state, Kinds.CAMPAIGN_SKILL);
    }

    public List<CampaignSkill> findBySessionIdOrderBySortOrder(UUID sessionId) {
        return inCampaign(sessionId, SORTED);
    }
}
