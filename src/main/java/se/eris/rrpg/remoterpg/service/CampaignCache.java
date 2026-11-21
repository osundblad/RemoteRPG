package se.eris.rrpg.remoterpg.service;

import org.springframework.core.Ordered;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;

/**
 * Something of each campaign as it was last committed, read from the database once and kept until it changes: the
 * mechanism of {@link TokenCache}, {@link WallCache} and {@link ObjectCache}. What is kept is immutable (records, not
 * entities: an entity belongs to one transaction), so readers on any thread share it.
 *
 * <p>A campaign is forgotten once a change of it commits ({@link #changed}), before any other work after the commit: the
 * fog's recalculation, asked for after the commit, must not read what went. A load that a commit overtook is not kept
 * (see {@link #changeCount}). Within a transaction that writes, nothing is loaded into the cache, as it would hold what
 * is not committed, unless the caller says it changes none of it ({@link #committed}).
 *
 * @param <V> what is kept of a campaign
 */
public final class CampaignCache<V> {

    private final ConcurrentMap<UUID, V> cache = new ConcurrentHashMap<>();
    /** Committed changes per campaign, and those of campaigns since deleted; read and changed under {@link #counting}. */
    private final Map<UUID, Long> changes = new HashMap<>();
    private long forgotten;
    private final Object counting = new Object();
    /** How many times a campaign was read from the database, for tests. */
    private final AtomicLong loads = new AtomicLong();

    /** Reads a campaign from the database; null when there is no such campaign. */
    private final Function<UUID, V> loader;
    /** What a campaign there is none of has: nothing. */
    private final V none;
    private final TransactionTemplate readOnly;
    /** Reads what is committed, whatever transaction the caller is in (see {@link #committed}). */
    private final TransactionTemplate separate;

    public CampaignCache(PlatformTransactionManager transactions, Function<UUID, V> loader, V none) {
        this.loader = loader;
        this.none = none;
        this.readOnly = new TransactionTemplate(transactions);
        this.readOnly.setReadOnly(true);
        this.separate = new TransactionTemplate(transactions);
        this.separate.setReadOnly(true);
        this.separate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /** The campaign: kept, or read (and kept unless the transaction under way writes). */
    public V get(UUID sessionId) {
        V cached = cache.get(sessionId);
        if (cached != null) {
            return cached;
        }
        // A transaction that writes may have changed what it has not committed: read in it, and keep nothing.
        if (TransactionSynchronizationManager.isActualTransactionActive()
                && !TransactionSynchronizationManager.isCurrentTransactionReadOnly()) {
            V current = load(sessionId);
            return current == null ? none : current;
        }
        return loadAndKeep(sessionId, readOnly);
    }

    /**
     * The campaign as last committed, kept for the next reader even from a transaction that writes: only for one that
     * changes none of it (the fog's recalculation, which writes the fog alone), as what it changed would not be in it.
     * A miss is read in a transaction of its own, on a connection of its own.
     */
    public V committed(UUID sessionId) {
        V cached = cache.get(sessionId);
        return cached != null ? cached : loadAndKeep(sessionId, separate);
    }

    /**
     * Something of the campaign changed in the transaction under way: it is forgotten once the transaction commits (at
     * once without one). A rolled back change leaves it as it is.
     */
    public void changed(UUID sessionId) {
        if (sessionId == null) {
            return;
        }
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            forget(sessionId);
            return;
        }
        // One synchronization per transaction, with every campaign it changed.
        @SuppressWarnings("unchecked")
        Set<UUID> changed = (Set<UUID>) TransactionSynchronizationManager.getResource(this);
        if (changed == null) {
            Set<UUID> campaigns = new HashSet<>();
            TransactionSynchronizationManager.bindResource(this, campaigns);
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    campaigns.forEach(CampaignCache.this::forget);
                }

                @Override
                public int getOrder() {
                    return Ordered.HIGHEST_PRECEDENCE;
                }

                @Override
                public void afterCompletion(int status) {
                    TransactionSynchronizationManager.unbindResourceIfPossible(CampaignCache.this);
                }
            });
            changed = campaigns;
        }
        changed.add(sessionId);
    }

    /** A deleted campaign: what is kept of it goes once the deletion commits, with its own count. */
    public void deleted(UUID sessionId) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            drop(sessionId);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                drop(sessionId);
            }

            @Override
            public int getOrder() {
                return Ordered.HIGHEST_PRECEDENCE;
            }
        });
    }

    /** Reads the campaign in {@code transaction} and keeps it, unless a change committed meanwhile. */
    private V loadAndKeep(UUID sessionId, TransactionTemplate transaction) {
        long before = changeCount(sessionId);
        V loaded = transaction.execute(_ -> load(sessionId));
        if (loaded == null) {
            // Not kept: campaign ids come from clients too, and made-up ones would fill the cache.
            return none;
        }
        cache.put(sessionId, loaded);
        // A change committed while loading may have been read or not: then it is not kept, and the next reader loads
        // again. A change is counted before its entry goes, so either it is seen here or it removes this one.
        if (changeCount(sessionId) != before) {
            cache.remove(sessionId, loaded);
        }
        return loaded;
    }

    private V load(UUID sessionId) {
        V loaded = loader.apply(sessionId);
        if (loaded != null) {
            loads.incrementAndGet();
        }
        return loaded;
    }

    /**
     * How many committed changes the campaign has had: its own count, plus every deleted campaign's, so it only ever
     * grows (a deleted campaign's count is dropped, but added to {@link #forgotten}).
     */
    private long changeCount(UUID sessionId) {
        synchronized (counting) {
            return changes.getOrDefault(sessionId, 0L) + forgotten;
        }
    }

    /** Counts a committed change of the campaign, then drops what is kept of it. */
    void forget(UUID sessionId) {
        synchronized (counting) {
            changes.merge(sessionId, 1L, Long::sum);
        }
        cache.remove(sessionId);
    }

    private void drop(UUID sessionId) {
        synchronized (counting) {
            Long counted = changes.remove(sessionId);
            forgotten += (counted == null ? 0 : counted) + 1;
        }
        cache.remove(sessionId);
    }

    /** How many times a campaign was read from the database, for tests. */
    long loads() {
        return loads.get();
    }

    /** How many campaigns are kept, for tests. */
    int kept() {
        return cache.size();
    }
}
