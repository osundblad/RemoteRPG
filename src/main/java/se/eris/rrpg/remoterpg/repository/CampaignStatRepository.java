package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The stats of each campaign's sheets (see {@link PlayRepository}). */
@Repository
public class CampaignStatRepository extends PlayRepository<CampaignStat> {

    private static final Comparator<CampaignStat> SORTED = Comparator.comparingInt(CampaignStat::getSortOrder)
            .thenComparing(CampaignStat::getId);

    public CampaignStatRepository(PlayState state) {
        super(state, Kinds.CAMPAIGN_STAT);
    }

    public List<CampaignStat> findBySessionIdOrderBySortOrder(UUID sessionId) {
        return inCampaign(sessionId, SORTED);
    }
}
