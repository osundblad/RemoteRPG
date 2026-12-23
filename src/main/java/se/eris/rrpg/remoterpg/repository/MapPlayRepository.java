package se.eris.rrpg.remoterpg.repository;

import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.Kind;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;

/**
 * The repository of things kept on a map (tokens, walls, objects, floors, notes, drawings): those whose kind groups
 * them by their map (see {@link Kind#groupOf}).
 *
 * @param <E> the entity
 */
public abstract class MapPlayRepository<E> extends PlayRepository<E> {

    protected MapPlayRepository(PlayState state, Kind<E> kind) {
        super(state, kind);
    }

    /** The one with this id, when it is on the map. */
    public Optional<E> findByIdAndMapId(UUID id, UUID mapId) {
        return findIn(campaignOfMap(mapId), id).filter(e -> mapId.equals(kind.groupOf().apply(e)));
    }

    /** Everything of this kind on the campaign's maps, in no particular order. */
    public List<E> findAllBySessionId(UUID sessionId) {
        return allInCampaign(sessionId);
    }

    /**
     * How many are on the map now, as the transaction under way sees it: its changes to this kind and what its
     * deletions take with them.
     */
    public long countByMapId(UUID mapId) {
        CampaignRows rows = state.current(campaignOfMap(mapId), Set.of(kind));
        return rows == null ? 0 : rows.group(kind, mapId).size();
    }

    /**
     * How many on the map have a row like this now, as {@link #countByMapId}: counted on the rows as they are kept, so
     * the transaction gets no copy of each thing on the map to look after only to count them.
     *
     * @param <R> the kind's row
     */
    protected <R extends Record> long countOnMap(UUID mapId, Class<R> row, Predicate<R> counted) {
        CampaignRows rows = state.current(campaignOfMap(mapId), Set.of(kind));
        return rows == null ? 0
                : rows.group(kind, mapId).stream().filter(stored -> counted.test(row.cast(stored.row()))).count();
    }
}
