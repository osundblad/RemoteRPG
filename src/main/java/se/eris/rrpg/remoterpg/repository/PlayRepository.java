package se.eris.rrpg.remoterpg.repository;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.Kind;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.function.ToIntFunction;
import java.util.stream.Collectors;

/**
 * What the repositories of the play state's things share: the methods of a Spring Data repository the services use,
 * over the campaigns kept in memory ({@link PlayState}) rather than the database. A thing found in a transaction is the
 * transaction's own copy; what it changes in it is saved when the transaction commits, saved or not, as with JPA.
 *
 * @param <E> the entity
 */
public abstract class PlayRepository<E> {

    protected final PlayState state;
    protected final Kind<E> kind;

    protected PlayRepository(PlayState state, Kind<E> kind) {
        this.state = state;
        this.kind = kind;
    }

    public Optional<E> findById(@Nullable UUID id) {
        return id == null ? Optional.empty() : state.find(kind, id);
    }

    public boolean existsById(UUID id) {
        return findById(id).isPresent();
    }

    /** The kind of thing it is of. */
    public Kind<E> kind() {
        return kind;
    }

    /** Whether a campaign in memory has it as last committed, at this moment (see {@link PlayState#hasCommitted}). */
    public boolean isCommitted(UUID id) {
        return state.hasCommitted(kind, id);
    }

    public List<E> findAllById(Iterable<UUID> ids) {
        List<E> found = new ArrayList<>();
        ids.forEach(id -> findById(id).ifPresent(found::add));
        return found;
    }

    public <S extends E> S save(S entity) {
        state.save(kind, entity);
        return entity;
    }

    public <S extends E> List<S> saveAll(Iterable<S> entities) {
        List<S> saved = new ArrayList<>();
        entities.forEach(entity -> saved.add(save(entity)));
        return saved;
    }

    /**
     * Saves a thing that must be new: one with the id of a thing its campaign has is refused (undo brings back a
     * deleted thing with its own id).
     */
    public E insert(E entity) {
        return state.insert(kind, entity);
    }

    /** Of the campaign's things deleted earlier, those it has not got again: what an undo puts back. */
    public List<E> stillGone(UUID campaignId, Collection<E> deleted) {
        return deleted.stream().filter(e -> findIn(campaignId, kind.idOf().apply(e)).isEmpty()).toList();
    }

    public void delete(E entity) {
        state.delete(kind, campaignOf(entity), kind.idOf().apply(entity));
    }

    public void deleteById(UUID id) {
        state.delete(kind, state.campaignOf(kind, id), id);
    }

    public void deleteAll(Iterable<? extends E> entities) {
        entities.forEach(this::delete);
    }

    public void deleteAllById(Iterable<? extends UUID> ids) {
        ids.forEach(this::deleteById);
    }

    /** A copy of the entity of its own, which no transaction holds: to keep after the thing is deleted. */
    public E copyOf(E entity) {
        return kind.toEntity().apply(kind.toStored().apply(entity));
    }

    /** The campaign of an entity. */
    protected UUID campaignOf(E entity) {
        UUID scope = kind.scopeOf().apply(entity);
        return kind.scopedByMap() ? campaignOfMap(scope) : scope;
    }

    protected @Nullable UUID campaignOfMap(@Nullable UUID mapId) {
        return mapId == null ? null : state.campaignOf(Kinds.GAME_MAP, mapId);
    }

    /** Every one of the campaign's, in this order. */
    protected List<E> inCampaign(UUID campaignId, Comparator<E> order) {
        return sorted(allInCampaign(campaignId), order);
    }

    /** Every one on the map, in this order. */
    protected List<E> onMap(UUID mapId, Comparator<E> order) {
        return sorted(allOnMap(mapId), order);
    }

    /** Every one of the campaign's, in no order: for what needs none, such as a count or the highest of a value. */
    protected List<E> allInCampaign(UUID campaignId) {
        return state.findAll(kind, campaignId, null);
    }

    /** Every one on the map, in no order: for what needs none, such as a count or the highest of a value. */
    protected List<E> allOnMap(UUID mapId) {
        return state.findAll(kind, campaignOfMap(mapId), mapId);
    }

    /** The one with this id, when it is the campaign's. */
    protected Optional<E> findIn(@Nullable UUID campaignId, @Nullable UUID id) {
        return campaignId == null || id == null ? Optional.empty() : state.find(kind, campaignId, id);
    }

    /**
     * How many of the campaign's are there now, as the transaction under way sees it: its changes to this kind and what
     * its deletions take with them.
     */
    protected long countInCampaign(UUID campaignId) {
        CampaignRows rows = state.current(campaignId, Set.of(kind));
        return rows == null ? 0 : rows.count(kind);
    }

    /**
     * The ones with these ids, as committed, by id: without reading their campaigns into memory. For a kind written at
     * once (see {@link PlayState#fromDatabase}).
     */
    protected Map<UUID, E> committedById(Collection<UUID> ids) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        String marks = ids.stream().map(_ -> "?").collect(Collectors.joining(", "));
        return state.fromDatabase(kind, "t." + kind.table().keys().getFirst() + " in (" + marks + ")", ids.toArray())
                .stream().collect(Collectors.toMap(kind.idOf(), Function.identity()));
    }

    /** The order things were made in: the time they were made, then their ids for those made at once. */
    protected static <T> Comparator<T> made(Function<T, Instant> createdAt, Function<T, UUID> id) {
        return Comparator.comparing(createdAt).thenComparing(id);
    }

    /** Bottom first, as the board stacks things: by their stack order, then in the order they were made in. */
    protected static <T> Comparator<T> stacked(ToIntFunction<T> stackOrder, Function<T, Instant> createdAt,
                                               Function<T, UUID> id) {
        return Comparator.comparingInt(stackOrder).thenComparing(made(createdAt, id));
    }

    protected static <T> List<T> sorted(List<T> list, Comparator<T> order) {
        List<T> sorted = new ArrayList<>(list);
        sorted.sort(order);
        return sorted;
    }

    /**
     * Those of {@code all} that pass the test, in this order: picked first, so that only they are sorted. For
     * {@link #allInCampaign} and {@link #allOnMap}.
     */
    protected static <T> List<T> sortedWhere(List<T> all, Predicate<T> test, Comparator<T> order) {
        List<T> found = all.stream().filter(test).collect(Collectors.toCollection(ArrayList::new));
        found.sort(order);
        return found;
    }
}
