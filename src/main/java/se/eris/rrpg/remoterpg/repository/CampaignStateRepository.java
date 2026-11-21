package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The states tokens can be in, of each campaign (see {@link PlayRepository}). */
@Repository
public class CampaignStateRepository extends PlayRepository<CampaignState> {

    private static final Comparator<CampaignState> SORTED = Comparator.comparingInt(CampaignState::getSortOrder)
            .thenComparing(CampaignState::getId);

    public CampaignStateRepository(PlayState state) {
        super(state, Kinds.CAMPAIGN_STATE);
    }

    public List<CampaignState> findBySessionIdOrderBySortOrder(UUID sessionId) {
        return inCampaign(sessionId, SORTED);
    }
}
