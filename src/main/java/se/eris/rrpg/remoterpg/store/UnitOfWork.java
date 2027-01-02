package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.Nullable;
import org.springframework.core.Ordered;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;

/**
 * What one transaction reads and changes of the play state, as Hibernate's persistence context did: the entities it
 * finds are copies of what is committed, the same copy each time, and whatever it changes in them (saved or not) is
 * compared with what is committed when it commits. A commit with a change that is written at once (see
 * {@link Kind#atOnce}: a new member or map, a setting) writes its changes to the database in the transaction, with what
 * waited of the campaign in {@link DelayedWrites}; when one written at once fails, everything is rolled back. The
 * changes of any other commit (a move, a turn) wait there, some of them only until the writer gets to them (a map
 * hidden, see {@link Kind#soon()}). After the commit the campaign's new state replaces the old in the
 * {@link CampaignStore}, first of all the work after the commit. A rollback leaves everything as it was.
 *
 * <p>A transaction that changes a campaign holds its turn ({@code CampaignOrder}) from the first time it reads or
 * changes it until it ends, so what it read stays what is committed. It may change one campaign only (two turns taken
 * in different orders could wait for each other forever); others it reads as committed. When its thread has a
 * campaign's turn already, as a request has, that is the one it may change. A read-only transaction reads what is
 * committed and takes no turn.
 */
final class UnitOfWork implements TransactionSynchronization {

    private final PlayState state;
    private final boolean readOnly;
    /** The campaign this unit may change, once it read or changed it; null before. */
    private @Nullable UUID campaign;
    /** That campaign as committed when this unit took its turn (empty for one being made). */
    private CampaignRows base;
    private final Map<Kind<?>, Map<UUID, Object>> tracked = new HashMap<>();
    private final Map<Kind<?>, Set<UUID>> deleted = new HashMap<>();
    /** Other campaigns as first read, so that a unit sees each the same throughout. */
    private final Map<UUID, Optional<CampaignRows>> seen = new HashMap<>();
    /** What {@link #current} gave last, by the kinds it was asked for. */
    private final Map<Set<Kind<?>>, Current> currents = new HashMap<>();
    private boolean locked;
    private Commit commit;
    /** Whether nothing else writes the campaign's changes until this unit has told how its commit ended. */
    private boolean writing;

    /** The campaign with these changes: the same again, with what was worked out of it, while the changes are the same. */
    private record Current(Map<Kind<?>, Map<UUID, Stored>> changes, CampaignRows rows) {
    }

    /**
     * What {@link #beforeCommit} made ready for after the commit: {@code written} when the changes are written in the
     * transaction, rather than waiting to be, and {@code soon} when some that wait are written as soon as they can be.
     */
    private record Commit(CampaignRows after, List<Change> changes, boolean written, boolean soon,
                          boolean campaignDeleted) {
    }

    UnitOfWork(PlayState state, boolean readOnly) {
        this.state = state;
        this.readOnly = readOnly;
    }

    /** The campaign as this unit sees it, taking its turn when this is the first campaign a writing unit touches. */
    private @Nullable CampaignRows rows(UUID campaignId, boolean write) {
        if (campaignId.equals(campaign)) {
            return base;
        }
        if (!readOnly && campaign == null && !state.order().hasAnotherTurnThan(campaignId)) {
            state.order().lock(campaignId);
            locked = true;
            campaign = campaignId;
            CampaignRows committed = state.store().committed(campaignId);
            base = committed == null ? CampaignRows.empty(campaignId) : committed;
            return base;
        }
        if (write) {
            throw new IllegalStateException(readOnly ? "A read-only transaction changes campaign " + campaignId
                    : campaign == null ? "Campaign " + campaignId + " is changed in another one's turn"
                    : "One transaction changes campaign " + campaign + " and " + campaignId);
        }
        return seen.computeIfAbsent(campaignId, id -> Optional.ofNullable(state.store().committed(id))).orElse(null);
    }

    /** The thing of a campaign with an id, or null: this unit's copy, when it may change the campaign. */
    <E> @Nullable E find(Kind<E> kind, @Nullable UUID campaignId, @Nullable UUID id) {
        if (campaignId == null || id == null) {
            return null;
        }
        CampaignRows rows = rows(campaignId, false);
        if (campaignId.equals(campaign)) {
            Map<UUID, Object> mine = tracked(kind);
            Object copy = mine.get(id);
            if (copy != null) {
                return kind.type().cast(copy);
            }
            if (deleted(kind).contains(id)) {
                return null;
            }
            Stored stored = rows.get(kind, id);
            if (stored == null) {
                return null;
            }
            E entity = kind.toEntity().apply(stored);
            mine.put(id, entity);
            return entity;
        }
        Stored stored = rows == null ? null : rows.get(kind, id);
        return stored == null ? null : kind.toEntity().apply(stored);
    }

    /** The things of a kind in a group of the campaign (a map), or all of them when {@code group} is null; no order. */
    <E> List<E> findAll(Kind<E> kind, @Nullable UUID campaignId, @Nullable UUID group) {
        List<E> found = new ArrayList<>();
        if (campaignId == null) {
            return found;
        }
        CampaignRows rows = rows(campaignId, false);
        if (campaignId.equals(campaign)) {
            Set<UUID> ids = new LinkedHashSet<>();
            stored(rows, kind, group).forEach(stored -> ids.add(kind.id(stored)));
            ids.addAll(tracked(kind).keySet());
            for (UUID id : ids) {
                E entity = find(kind, campaignId, id);
                if (entity != null && (group == null || group.equals(kind.groupOf().apply(entity)))) {
                    found.add(entity);
                }
            }
            return found;
        }
        stored(rows, kind, group).forEach(stored -> found.add(kind.toEntity().apply(stored)));
        return found;
    }

    private static Stream<Stored> stored(@Nullable CampaignRows rows, Kind<?> kind, @Nullable UUID group) {
        if (rows == null) {
            return Stream.empty();
        }
        return group == null ? rows.all(kind) : rows.group(kind, group).stream();
    }

    /** Keeps the entity as this unit's, to be compared with what is committed when the unit commits. */
    <E> E save(Kind<E> kind, E entity) {
        UUID campaignId = campaignOf(kind, entity);
        rows(campaignId, true);
        UUID id = kind.idOf().apply(entity);
        tracked(kind).put(id, entity);
        deleted(kind).remove(id);
        return entity;
    }

    /** Like {@link #save}, for a thing that must be new: one with the id of a thing of the campaign is refused. */
    <E> E insert(Kind<E> kind, E entity) {
        UUID campaignId = campaignOf(kind, entity);
        CampaignRows rows = rows(campaignId, true);
        UUID id = kind.idOf().apply(entity);
        Object mine = tracked(kind).get(id);
        boolean exists = mine != null ? mine != entity : rows.get(kind, id) != null && !deleted(kind).contains(id);
        if (exists) {
            throw new DuplicateKeyException("The " + kind + " " + id + " exists");
        }
        return save(kind, entity);
    }

    /** Deletes the thing of a campaign with an id, if there is one. */
    void delete(Kind<?> kind, UUID campaignId, UUID id) {
        CampaignRows rows = rows(campaignId, true);
        tracked(kind).remove(id);
        if (rows.get(kind, id) != null) {
            deleted(kind).add(id);
        }
    }

    /**
     * The campaign with this unit's changes so far (for the board's records it reads); null when there is none. With
     * {@code kinds}, only the changes to those kinds and what deletions do to them are in it, which is all a reader of
     * those kinds needs, and cheaper.
     */
    @Nullable CampaignRows current(UUID campaignId, Set<Kind<?>> kinds) {
        CampaignRows rows = rows(campaignId, false);
        if (!campaignId.equals(campaign)) {
            return rows;
        }
        Map<Kind<?>, Map<UUID, Stored>> changes = changes(kinds);
        CampaignRows now = changes.isEmpty() ? base : with(kinds, changes);
        return now.get(Kinds.GAME_SESSION, campaign) == null ? null : now;
    }

    private CampaignRows with(@Nullable Set<Kind<?>> kinds, Map<Kind<?>, Map<UUID, Stored>> changes) {
        Current last = currents.get(kinds);
        if (last == null || !last.changes().equals(changes)) {
            last = new Current(changes, base.with(Cascades.apply(base, changes)));
            currents.put(kinds, last);
        }
        return last.rows();
    }

    /** Whether the unit holds the thing (changed or not, or deleted), so that it is of the unit's campaign. */
    boolean holds(Kind<?> kind, UUID id) {
        return campaign != null && (tracked(kind).containsKey(id) || deleted(kind).contains(id)
                || base.get(kind, id) != null);
    }

    /** The campaign this unit may change; null when it touched none yet. */
    UUID campaign() {
        return campaign;
    }

    /** How many things the unit holds a copy of: each is compared with its row as the unit commits. */
    int copies() {
        return tracked.values().stream().mapToInt(Map::size).sum();
    }

    private <E> UUID campaignOf(Kind<E> kind, E entity) {
        UUID scope = kind.scopeOf().apply(entity);
        if (scope == null) {
            throw new IllegalArgumentException("The " + kind + " has no campaign");
        }
        if (!kind.scopedByMap()) {
            return scope;
        }
        if (holds(Kinds.GAME_MAP, scope)) {
            return campaign;
        }
        UUID found = state.store().campaignOf(Kinds.GAME_MAP, scope);
        if (found == null) {
            throw new IllegalArgumentException("No map " + scope + " for the " + kind);
        }
        return found;
    }

    /** By kind and id: the rows of each thing that differs from what is committed, null for each that went. */
    private Map<Kind<?>, Map<UUID, Stored>> changes() {
        return changes(null);
    }

    /** {@link #changes()}, of these kinds and the campaign itself only (null: all), and every deletion. */
    private Map<Kind<?>, Map<UUID, Stored>> changes(@Nullable Set<Kind<?>> kinds) {
        Map<Kind<?>, Map<UUID, Stored>> changes = new HashMap<>();
        tracked.forEach((kind, byId) -> {
            if (kinds != null && kind != Kinds.GAME_SESSION && !kinds.contains(kind)) {
                return;
            }
            byId.forEach((id, entity) -> {
                Stored now = toStored(kind, id, entity);
                if (!now.equals(base.get(kind, id))) {
                    TextWithoutNul.check(now);
                    StorableTimes.check(now, base.get(kind, id));
                    changes.computeIfAbsent(kind, _ -> new HashMap<>()).put(id, now);
                }
            });
        });
        deleted.forEach((kind, ids) -> ids.forEach(id -> changes.computeIfAbsent(kind, _ -> new HashMap<>())
                .put(id, null)));
        return changes;
    }

    @SuppressWarnings("unchecked")
    private <E> Stored toStored(Kind<E> kind, UUID id, Object entity) {
        E typed = (E) entity;
        if (!id.equals(kind.idOf().apply(typed))) {
            throw new IllegalStateException("The id of a " + kind + " changed from " + id);
        }
        if (!kind.scopedByMap() && !campaign.equals(kind.scopeOf().apply(typed))) {
            throw new IllegalStateException("The " + kind + " " + id + " moved to another campaign");
        }
        return kind.toStored().apply(typed);
    }

    @Override
    public void beforeCommit(boolean readOnlyTransaction) {
        if (readOnly || campaign == null) {
            return;
        }
        Map<Kind<?>, Map<UUID, Stored>> direct = changes();
        if (direct.isEmpty() && !writing) {
            return;
        }
        if (state.store().isLoaded(campaign) && state.store().committed(campaign) != base) {
            // Another transaction of this thread (REQUIRES_NEW) committed to the campaign since this one read it.
            throw new IllegalStateException("Campaign " + campaign + " changed under this transaction");
        }
        Map<UUID, Stored> sessions = direct.getOrDefault(Kinds.GAME_SESSION, Map.of());
        if (sessions.containsKey(campaign) && sessions.get(campaign) == null) {
            // The database's cascades take the rest. Nothing else writes the campaign from here on, so that no row of
            // it is put back once it is gone.
            startWriting();
            state.writer().waitBrieflyForLocks();
            state.flushJpa();
            state.writer().write(campaign, List.of(new Change(Kinds.GAME_SESSION, campaign, null, false)), true);
            commit = new Commit(null, List.of(), true, false, true);
            return;
        }
        Map<Kind<?>, Map<UUID, Stored>> all = Cascades.apply(base, direct);
        CampaignRows after = base.with(all);
        if (after.get(Kinds.GAME_SESSION, campaign) == null) {
            throw new IllegalStateException("There is no campaign " + campaign);
        }
        List<Change> atOnce = new ArrayList<>();
        List<Change> later = new ArrayList<>();
        boolean[] soon = new boolean[1];
        all.forEach((kind, byId) -> byId.forEach((id, now) -> {
            Stored before = base.get(kind, id);
            soon[0] |= kind.soon(before, now);
            (kind.atOnce(before, now) ? atOnce : later).add(Change.of(kind, id, before, now));
        }));
        boolean written = writing || !atOnce.isEmpty();
        if (written) {
            // With what waited of the campaign, so that the database has the campaign as it is now, and no row that
            // waited is written after this commit's newer one.
            startWriting();
            state.flushJpa();
            state.delayed().writeInCommit(campaign, atOnce, later);
        }
        List<Change> changes = new ArrayList<>(atOnce);
        changes.addAll(later);
        commit = new Commit(after, changes, written, soon[0], false);
    }

    /** Before the first row this commit writes: whoever writes the campaign's changes now may need one it locks. */
    private void startWriting() {
        if (!writing) {
            state.delayed().startCommit(campaign);
            writing = true;
        }
    }

    /** This unit's commit writes all of its changes to the campaign, with what waits of it, whatever they are. */
    void writeAtCommit(UUID campaignId) {
        rows(campaignId, true);
        startWriting();
    }

    @Override
    public void afterCommit() {
        if (commit == null) {
            return;
        }
        if (commit.campaignDeleted()) {
            try {
                state.store().deleted(campaign);
            } finally {
                writing = false;
                state.delayed().deleted(campaign);
            }
        } else {
            try {
                state.store().replace(campaign, base, commit.after(), commit.changes());
            } finally {
                // The database committed: what is written later waits even when memory could not take the commit.
                if (commit.written()) {
                    writing = false;
                    state.delayed().committed(campaign);
                } else {
                    state.delayed().changed(campaign, commit.changes());
                    if (commit.soon()) {
                        state.delayed().soon(campaign);
                    }
                }
            }
        }
    }

    @Override
    public void afterCompletion(int status) {
        TransactionSynchronizationManager.unbindResourceIfPossible(state);
        if (writing) {
            // Rolled back, or nobody knows: what waited waits again (writing it twice does no harm).
            writing = false;
            state.delayed().notCommitted(campaign);
        }
        if (locked) {
            locked = false;
            state.order().unlock(campaign);
        }
    }

    @Override
    public void suspend() {
        TransactionSynchronizationManager.unbindResourceIfPossible(state);
    }

    @Override
    public void resume() {
        TransactionSynchronizationManager.bindResource(state, this);
    }

    /** First of the work after the commit: what runs after it reads the new state. */
    @Override
    public int getOrder() {
        return Ordered.HIGHEST_PRECEDENCE;
    }

    private Map<UUID, Object> tracked(Kind<?> kind) {
        return tracked.computeIfAbsent(kind, _ -> new HashMap<>());
    }

    private Set<UUID> deleted(Kind<?> kind) {
        return deleted.computeIfAbsent(kind, _ -> new HashSet<>());
    }
}
