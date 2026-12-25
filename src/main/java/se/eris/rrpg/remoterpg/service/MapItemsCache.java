package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.Kind;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;

/**
 * A campaign's things of one kind (walls, objects, drawings, notes) as records, by map in the order the board draws
 * them: worked out once from a map's things of the kind and kept with the campaign's state (see {@link PlayState}),
 * and with the states after it until one of those things changes (see {@link CampaignRows#groupView}): a token moved
 * or a door opened reads no drawing again. Writers load their entities. Within a transaction that changed things of the kind, they are as it changed them.
 *
 * @param <E> the entity
 * @param <D> the record of it, never to be changed (nor an array in it)
 */
public abstract class MapItemsCache<E, D> {

    /** What a map's records are kept under, with the campaign's state, beside the kind and the map. */
    private static final String RECORDS = "records";

    private final PlayState state;
    private final Kind<E> kind;
    private final Set<Kind<?>> reads;
    private final Comparator<E> order;
    private final Function<E, D> record;

    /** {@code order} is the order a map's are drawn in, {@code record} what is kept of one. */
    protected MapItemsCache(PlayState state, Kind<E> kind, Comparator<E> order, Function<E, D> record) {
        this.state = state;
        this.kind = kind;
        this.reads = Set.of(kind, Kinds.GAME_MAP); // the maps too: one may be made in the same transaction
        this.order = order;
        this.record = record;
    }

    /** Those of a map of the campaign, in the board's order; none for a map or campaign there is none of. */
    public List<D> onMap(UUID sessionId, UUID mapId) {
        return onMap(state.current(sessionId, reads), mapId);
    }

    /** Those of a map as last committed, whatever the transaction under way changed. */
    public List<D> committedOnMap(UUID sessionId, UUID mapId) {
        return onMap(state.committed(sessionId), mapId);
    }

    private List<D> onMap(@Nullable CampaignRows rows, @Nullable UUID mapId) {
        if (rows == null || mapId == null || !rows.hasMap(mapId)) { // nothing is kept for a map just deleted
            return List.of();
        }
        return rows.groupView(kind, mapId, RECORDS, things -> things.stream().map(kind.toEntity())
                .sorted(order).map(record).toList());
    }

    /**
     * Something else worked out from a map's things, kept under {@code key} as the records are: {@code make} gets them
     * in the board's order, as copies nothing else holds, and what it makes is never to be changed. {@code none} for a
     * map or campaign there is none of.
     */
    protected <T> T view(UUID sessionId, @Nullable UUID mapId, String key, Function<List<E>, T> make, T none) {
        return view(state.current(sessionId, reads), mapId, key, make, none);
    }

    /** As {@link #view}, of the map as last committed, whatever the transaction under way changed. */
    protected <T> T committedView(UUID sessionId, @Nullable UUID mapId, String key, Function<List<E>, T> make,
                                  T none) {
        return view(state.committed(sessionId), mapId, key, make, none);
    }

    private <T> T view(@Nullable CampaignRows rows, @Nullable UUID mapId, String key, Function<List<E>, T> make,
                       T none) {
        if (rows == null || mapId == null || !rows.hasMap(mapId)) {
            return none;
        }
        return rows.groupView(kind, mapId, key, things -> make.apply(things.stream().map(kind.toEntity())
                .sorted(order).toList()));
    }
}
