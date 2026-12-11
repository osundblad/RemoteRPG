package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Handout;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** The campaigns' handouts (see {@link PlayRepository}). */
@Repository
public class HandoutRepository extends PlayRepository<Handout> {

    private static final Comparator<Handout> MADE = made(Handout::getCreatedAt, Handout::getId);

    public HandoutRepository(PlayState state) {
        super(state, Kinds.HANDOUT);
    }

    /** The campaign's handouts, in the order they were made. */
    public List<Handout> findBySessionId(UUID sessionId) {
        return inCampaign(sessionId, MADE);
    }

    /** The campaign's handout with this id. */
    @Override
    public Optional<Handout> findIn(UUID sessionId, UUID id) {
        return super.findIn(sessionId, id);
    }

    /** How many handouts the campaign has, as the transaction under way sees it. */
    public long countBySessionId(UUID sessionId) {
        return countInCampaign(sessionId);
    }
}
