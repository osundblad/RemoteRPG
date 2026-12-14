package se.eris.rrpg.remoterpg.repository;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Clock;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

/** The campaigns' clocks (see {@link PlayRepository}). */
@Repository
public class ClockRepository extends PlayRepository<Clock> {

    private static final Comparator<Clock> MADE = made(Clock::getCreatedAt, Clock::getId);

    public ClockRepository(PlayState state) {
        super(state, Kinds.CLOCK);
    }

    /** The campaign's clocks, in the order they were made. */
    public List<Clock> findBySessionId(UUID sessionId) {
        return inCampaign(sessionId, MADE);
    }

    /** The campaign's clock with this id. */
    @Override
    public Optional<Clock> findIn(UUID sessionId, UUID id) {
        return super.findIn(sessionId, id);
    }

    /** How many clocks the campaign has, as the transaction under way sees it. */
    public long countBySessionId(UUID sessionId) {
        return countInCampaign(sessionId);
    }
}
