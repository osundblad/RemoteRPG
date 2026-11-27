package se.eris.rrpg.remoterpg.repository;

import se.eris.rrpg.remoterpg.store.Kind;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.function.ToIntFunction;

/**
 * The repository of a campaign's list that the game master puts in order (its stats, skills, gear, states, hit
 * location tables and locations): each thing has a sort order, and those of the same sort order come by id.
 *
 * @param <E> the entity
 */
public abstract class SortedPlayRepository<E> extends PlayRepository<E> {

    private final Comparator<E> sorted;

    protected SortedPlayRepository(PlayState state, Kind<E> kind, ToIntFunction<E> sortOrder) {
        super(state, kind);
        this.sorted = Comparator.comparingInt(sortOrder).thenComparing(kind.idOf());
    }

    /** The campaign's, in their sort order. */
    public List<E> findBySessionIdOrderBySortOrder(UUID sessionId) {
        return inCampaign(sessionId, sorted);
    }
}
