package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.CampaignCreature;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/** The campaigns' creature libraries (see {@link PlayRepository}). */
@Repository
public class CampaignCreatureRepository extends PlayRepository<CampaignCreature> {

    private static final Comparator<CampaignCreature> BY_NAME = Comparator
            .comparing((CampaignCreature c) -> c.getName().toLowerCase(Locale.ROOT))
            .thenComparing(CampaignCreature::getId);

    public CampaignCreatureRepository(PlayState state) {
        super(state, Kinds.CAMPAIGN_CREATURE);
    }

    /** The campaign's creatures, by name (ignoring case). */
    public List<CampaignCreature> findBySessionId(UUID sessionId) {
        return inCampaign(sessionId, BY_NAME);
    }
}
