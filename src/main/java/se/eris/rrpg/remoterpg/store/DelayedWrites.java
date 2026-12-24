package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.SmartLifecycle;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.LongSupplier;

/**
 * The changes written later (see {@link Kind#atOnce}: tokens, walls, objects, floors, drawings, notes, sheets, fog, and
 * what play changes of a map and of the campaign itself, as the turn, the fight and the game time) wait here, per
 * campaign, until the oldest has waited {@link StoreProperties#flushDelay()}; then all of the campaign's are written in
 * one transaction, each thing once with what it is now (a token moved fifty times is one update). So what the database
 * has of a campaign is the campaign as it was at one moment. A commit that writes something at once takes what waits
 * with it, into its own transaction ({@link #writeInCommit}), for the same reason, and so that a row that waited is
 * never written after a newer one of the commit's. Only what is written at once can make the commit fail: any of the
 * rest that the database refuses is left out of it, and waits.
 *
 * <p>What fails to be written waits again and is tried again a little later, so a campaign never goes from memory with
 * anything unwritten. After {@link #ISOLATE_AFTER} failures in a row the campaign's changes are written one by one,
 * each in its own transaction, so that one the database refuses keeps waiting (and is logged) while the rest are
 * written; not while the database cannot be reached ({@link DatabaseAway}), when all of them wait until it can.
 * With no delay, changes are written once they commit.
 *
 * <p>When the server stops (after the requests under way, see {@link #getPhase()}) everything is written; what still
 * cannot be is saved as JSON in {@link StoreProperties#unwrittenDir()}. A crash loses what waits: at most the delay.
 * Also forgets the campaigns nobody used for {@link StoreProperties#campaignIdle()}.
 */
@Component
public class DelayedWrites implements SmartLifecycle {

    private static final Logger LOG = LoggerFactory.getLogger(DelayedWrites.class);
    /** How often a campaign that idles is looked for. */
    private static final long FORGET_EVERY_MS = 30_000;
    /** How long the stop tries to write what waits. */
    private static final long STOP_TRIES_MS = 15_000;
    /** After this many failures in a row a campaign's changes are written one by one, to find the one that fails. */
    static final int ISOLATE_AFTER = 3;
    /**
     * How long a commit waits for the campaign's changes that are being written just then, holding the campaign's turn;
     * longer than their transaction waits for a connection and then for a row another has locked
     * ({@link RowWriter#LOCK_WAITS_MS}), which may be this commit's.
     */
    static final long COMMIT_WAITS_MS = 10_000;

    /** A thing of a campaign: what waits once per thing. */
    private record Key(Kind<?> kind, UUID id) {
    }

    /** Why something could not be written. */
    private enum Why {
        /** The database refuses what was to be written, and will the next time. */
        REFUSED,
        /** Another transaction had a row for too long. */
        BUSY,
        /** The database could not be reached. */
        AWAY;

        static Why of(Throwable failure) {
            if (DatabaseAway.is(failure)) {
                return AWAY;
            }
            return DatabaseAway.orBusy(failure) ? BUSY : REFUSED;
        }
    }

    /** What waits of one campaign. Its fields are read and changed while holding it. */
    private static final class Waiting {
        /** Held while writing, so that one campaign's writes follow each other. */
        private final ReentrantLock writing = new ReentrantLock();
        private Map<Key, Change> changes = new LinkedHashMap<>();
        /** What is being written now: still unwritten, until it is. */
        private Map<Key, Change> writingNow = Map.of();
        /** When the oldest change of {@link #changes} came. */
        private long since;
        /** When the oldest change of {@link #writingNow} came, while a commit writes it (see {@link #writeInCommit}). */
        private long writingSince;
        /** What the commit that writes now left out, as the database refused it: it waits again when it is through. */
        private Map<Key, Change> leftOut = Map.of();
        /** Those the database refused when they were last written by themselves: a commit does not try them again. */
        private Set<Key> refused = Set.of();
        private int failures;
        /** Why the last write failed; null when it did not. */
        private @Nullable Why why;
        private long retryAt;
        private boolean deleted;
    }

    private final RowWriter writer;
    private final TransactionTemplate transaction;
    private final CampaignStore store;
    private final CampaignOrder order;
    private final StoreProperties properties;
    private final LongSupplier clock;
    private final ConcurrentMap<UUID, Waiting> waiting = new ConcurrentHashMap<>();
    private ScheduledExecutorService executor;
    private volatile boolean running;
    /** After the stop, changes are written once they commit. */
    private volatile boolean stopped;
    private long forgotAt;

    @Autowired
    public DelayedWrites(RowWriter writer, PlatformTransactionManager transactions, CampaignStore store,
                         CampaignOrder order, StoreProperties properties) {
        this(writer, transactions, store, order, properties, System::currentTimeMillis);
    }

    DelayedWrites(RowWriter writer, PlatformTransactionManager transactions, CampaignStore store, CampaignOrder order,
                  StoreProperties properties, LongSupplier clock) {
        this.writer = writer;
        // Its own transaction, also when called after a commit, while the committed one is still bound.
        this.transaction = new TransactionTemplate(transactions);
        this.transaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.store = store;
        this.order = order;
        this.properties = properties;
        this.clock = clock;
    }

    /** Changes of a campaign that committed, to be written (at once when there is no delay). */
    void changed(UUID campaignId, List<Change> changes) {
        Waiting w = waiting.computeIfAbsent(campaignId, _ -> new Waiting());
        synchronized (w) {
            if (w.changes.isEmpty()) {
                w.since = clock.getAsLong();
            }
            for (Change change : changes) {
                w.changes.merge(new Key(change.kind(), change.id()), change, Change::then);
            }
        }
        if (properties.flushDelay().isZero() || stopped) {
            write(campaignId, w);
        }
    }

    /**
     * A deleted campaign: what waits of it is dropped (the database's cascades took its rows). Its deletion may hold
     * its changes ({@link #startCommit}), which ends with this: so nothing of it is written after its rows went.
     */
    void deleted(UUID campaignId) {
        Waiting w = waiting.remove(campaignId);
        if (w == null) {
            return;
        }
        synchronized (w) {
            w.deleted = true;
            w.changes = new LinkedHashMap<>();
        }
        if (w.writing.isHeldByCurrentThread()) {
            w.writing.unlock();
        }
    }

    /**
     * A transaction is about to commit changes to the campaign, some of them at once, or its deletion: until its end
     * is told, on this thread, with {@link #committed}, {@link #notCommitted} or {@link #deleted}, nothing else writes
     * the campaign's changes. Taken before the commit writes anything, so that whoever is writing them now does not
     * wait for a row of the commit's meanwhile; it fails when they are not through in {@link #COMMIT_WAITS_MS}. The
     * caller holds the campaign's turn.
     */
    void startCommit(UUID campaignId) {
        Waiting w = waiting.computeIfAbsent(campaignId, _ -> new Waiting());
        boolean mine;
        try {
            mine = w.writing.tryLock(COMMIT_WAITS_MS, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            mine = false;
        }
        if (!mine) {
            throw new CannotAcquireLockException("The changes of campaign " + campaignId + " are still being written");
        }
    }

    /**
     * Writes the changes of the commit that {@link #startCommit started} in its transaction, with what waited of the
     * campaign, each thing once with what it is now: first those written {@code atOnce}, which fail the commit when
     * they cannot be written; then what waited and the commit's {@code later} changes. Any of these the database
     * refuses is left out and waits again, as it would have without this commit: nobody may keep a campaign from
     * being changed by leaving something in it that cannot be written.
     */
    void writeInCommit(UUID campaignId, List<Change> atOnce, List<Change> later) {
        Waiting w = waiting.get(campaignId);
        Map<Key, Change> rest;
        Set<Key> refused;
        synchronized (w) {
            rest = new LinkedHashMap<>(w.changes);
            refused = w.refused;
            w.writingNow = w.changes;
            w.writingSince = w.since;
            w.changes = new LinkedHashMap<>();
        }
        writer.waitBrieflyForLocks();
        List<Change> first = new ArrayList<>();
        for (Change change : atOnce) {
            Change waited = rest.remove(new Key(change.kind(), change.id()));
            first.add(waited == null ? change : waited.then(change));
        }
        writer.write(campaignId, first, true);
        Map<Key, Change> leftOut = new LinkedHashMap<>();
        for (Change change : later) {
            rest.merge(new Key(change.kind(), change.id()), change, Change::then);
        }
        for (Key key : refused) {
            Change change = rest.get(key);
            if (change != null && change.now() != null) {
                leftOut.put(key, rest.remove(key));
            }
        }
        Set<Key> nowRefused = new LinkedHashSet<>(refused);
        RuntimeException failure = rest.isEmpty() ? null : whyLeft(campaignId, rest.values());
        if (failure != null) {
            // Another transaction's lock is waited for once: the campaign's turn is held meanwhile
            boolean busy = Why.of(failure) == Why.BUSY;
            for (Map.Entry<Key, Change> entry : inWriteOrder(rest)) {
                failure = busy ? null : whyLeft(campaignId, List.of(entry.getValue()));
                busy |= failure != null && Why.of(failure) == Why.BUSY;
                if (busy || failure != null) {
                    leftOut.put(entry.getKey(), entry.getValue());
                }
                if (!busy && failure != null && nowRefused.add(entry.getKey())) {
                    logRefused(campaignId, entry.getValue(), failure);
                }
            }
        }
        synchronized (w) {
            w.leftOut = leftOut;
            w.refused = nowRefused;
        }
    }

    /**
     * Writes the changes in the transaction under way; when that fails, which leaves the transaction without them, why
     * it did, and null when they are written. Fails itself when the database cannot be reached.
     */
    private @Nullable RuntimeException whyLeft(UUID campaignId, Collection<Change> changes) {
        try {
            writer.writeOrLeave(campaignId, changes);
            return null;
        } catch (RuntimeException e) {
            if (DatabaseAway.is(e)) {
                throw e;
            }
            return e;
        }
    }

    /** Said once for each thing the database refuses: it is tried again every minute or so. */
    private static void logRefused(UUID campaignId, Change change, RuntimeException why) {
        LOG.error("Writing the {} {} of campaign {} failed; it waits, the campaign's other changes are written",
                change.kind(), change.id(), campaignId, why);
    }

    /** The transaction that wrote what waited of the campaign has committed: only what it left out waits again. */
    void committed(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null || !w.writing.isHeldByCurrentThread()) {
            return;
        }
        Map<Key, Change> leftOut;
        synchronized (w) {
            leftOut = w.leftOut;
            w.leftOut = Map.of();
            if (!leftOut.isEmpty()) {
                waitAgain(w, leftOut, w.writingNow.isEmpty() ? clock.getAsLong() : w.writingSince,
                        Why.REFUSED);
            }
        }
        if (leftOut.isEmpty()) {
            written(campaignId, w);
        }
        w.writing.unlock();
    }

    /**
     * The transaction that wrote what waited of the campaign, or was to, did not commit: it waits again, as long as it
     * had.
     */
    void notCommitted(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null || !w.writing.isHeldByCurrentThread()) {
            return;
        }
        synchronized (w) {
            if (!w.writingNow.isEmpty() && !w.deleted) {
                Map<Key, Change> back = new LinkedHashMap<>(w.writingNow);
                w.changes.forEach((key, change) -> back.merge(key, change, Change::then));
                w.changes = back;
                w.since = w.writingSince;
            }
            w.writingNow = Map.of();
            w.leftOut = Map.of();
            if (w.changes.isEmpty() && !store.isLoaded(campaignId)) {
                waiting.remove(campaignId, w); // a campaign that was not made after all
            }
        }
        w.writing.unlock();
    }

    /** Writes what waits of the campaign now, whatever the delay; false when it failed (it waits again then). */
    boolean writeNow(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        return w == null || write(campaignId, w);
    }

    /** Whether anything of the campaign waits to be written, or is being written. */
    public boolean hasUnwritten(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null) {
            return false;
        }
        synchronized (w) {
            return !w.changes.isEmpty() || !w.writingNow.isEmpty();
        }
    }

    /** How many things wait to be written, of all campaigns. */
    public int unwritten() {
        int count = 0;
        for (Waiting w : waiting.values()) {
            synchronized (w) {
                count += w.changes.size() + w.writingNow.size();
            }
        }
        return count;
    }

    /** How many campaigns' changes failed to be written {@code times} times in a row, or more. */
    public int failing(int times) {
        int count = 0;
        for (Waiting w : waiting.values()) {
            synchronized (w) {
                if (w.failures >= times) {
                    count++;
                }
            }
        }
        return count;
    }

    private boolean write(UUID campaignId, Waiting w) {
        w.writing.lock();
        try {
            Map<Key, Change> batch;
            long batchSince;
            boolean isolate;
            synchronized (w) {
                if (w.deleted || w.changes.isEmpty()) {
                    return true;
                }
                batch = w.changes;
                batchSince = w.since;
                isolate = w.failures >= ISOLATE_AFTER && w.why == Why.REFUSED;
                w.changes = new LinkedHashMap<>();
                w.writingNow = batch;
            }
            if (isolate) {
                return writeOneByOne(campaignId, w, batch, batchSince);
            }
            try {
                transaction.executeWithoutResult(_ -> writeBriefly(campaignId, batch.values()));
                written(campaignId, w);
                return true;
            } catch (RuntimeException e) {
                Why why = Why.of(e);
                synchronized (w) {
                    Why before = w.why;
                    if (!waitAgain(w, batch, batchSince, why)) {
                        return false;
                    }
                    if (why == Why.REFUSED) {
                        LOG.warn("Writing {} changes of campaign {} failed ({} times in a row); tried again later",
                                batch.size(), campaignId, w.failures, e);
                    } else if (why != before) {
                        // Once per time it is, and without the trace: every campaign in play says the same.
                        LOG.warn("The database cannot be reached, or is busy: the changes of campaign {} wait, and are "
                                + "tried again until they are written ({})", campaignId, e.toString());
                    }
                }
                return false;
            }
        } finally {
            w.writing.unlock();
        }
    }

    /** Writes the changes in the transaction under way, which gives up rather than wait long for a locked row. */
    private void writeBriefly(UUID campaignId, Collection<Change> changes) {
        writer.waitBrieflyForLocks();
        writer.write(campaignId, changes, false);
    }

    /**
     * Writes the changes each in its own transaction, deletions first, in the order {@link RowWriter} writes them, so
     * that one the database refuses does not hold back the others; those that fail wait again. When the database can
     * no longer be reached, or is busy, all that are left do.
     */
    private boolean writeOneByOne(UUID campaignId, Waiting w, Map<Key, Change> batch, long batchSince) {
        Map<Key, Change> failed = new LinkedHashMap<>();
        Set<Key> refusedBefore;
        synchronized (w) {
            refusedBefore = w.refused;
        }
        Set<Key> refused = new LinkedHashSet<>();
        Why why = Why.REFUSED;
        for (Map.Entry<Key, Change> entry : inWriteOrder(batch)) {
            Change change = entry.getValue();
            if (why != Why.REFUSED) {
                failed.put(entry.getKey(), change);
                continue;
            }
            try {
                transaction.executeWithoutResult(_ -> writeBriefly(campaignId, List.of(change)));
            } catch (RuntimeException e) {
                failed.put(entry.getKey(), change);
                why = Why.of(e);
                if (why != Why.REFUSED) {
                    continue;
                }
                refused.add(entry.getKey());
                if (!refusedBefore.contains(entry.getKey())) {
                    logRefused(campaignId, change, e);
                }
            }
        }
        if (failed.isEmpty()) {
            written(campaignId, w);
            return true;
        }
        synchronized (w) {
            if (waitAgain(w, failed, batchSince, why)) {
                if (why == Why.REFUSED) {
                    w.refused = refused;
                }
                LOG.warn("{} of {} changes of campaign {} failed ({} times in a row); tried again later",
                        failed.size(), batch.size(), campaignId, w.failures);
            }
        }
        return false;
    }

    /** The changes in the order {@link RowWriter} writes them: deletions the kinds' order back, then the rest. */
    private static List<Map.Entry<Key, Change>> inWriteOrder(Map<Key, Change> batch) {
        List<Map.Entry<Key, Change>> deleted = new ArrayList<>();
        List<Map.Entry<Key, Change>> saved = new ArrayList<>();
        for (Map.Entry<Key, Change> entry : batch.entrySet()) {
            (entry.getValue().now() == null ? deleted : saved).add(entry);
        }
        Comparator<Map.Entry<Key, Change>> byKind = Comparator.comparingInt(e -> Kinds.ALL.indexOf(e.getKey().kind()));
        deleted.sort(byKind.reversed());
        saved.sort(byKind);
        List<Map.Entry<Key, Change>> all = new ArrayList<>(deleted);
        all.addAll(saved);
        return all;
    }

    /** What was being written is. */
    private static void written(UUID campaignId, Waiting w) {
        boolean hadToWait;
        synchronized (w) {
            hadToWait = w.why == Why.AWAY || w.why == Why.BUSY;
            w.writingNow = Map.of();
            w.failures = 0;
            w.why = null;
            w.refused = Set.of();
        }
        if (hadToWait) {
            LOG.info("The changes of campaign {} that had to wait are written", campaignId);
        }
    }

    /**
     * What failed to be written waits again, in front of what came meanwhile, which is newer; false when the campaign
     * was deleted meanwhile, which drops it. Called holding {@code w}.
     */
    private boolean waitAgain(Waiting w, Map<Key, Change> unwritten, long since, Why why) {
        w.writingNow = Map.of();
        if (w.deleted) {
            return false;
        }
        Map<Key, Change> back = new LinkedHashMap<>(unwritten);
        w.changes.forEach((key, change) -> back.merge(key, change, Change::then));
        w.changes = back;
        w.since = since;
        w.failures++;
        w.why = why;
        w.retryAt = clock.getAsLong() + Math.min(60_000, 500L << Math.min(w.failures, 7));
        return true;
    }

    /** Writes the campaigns whose oldest change waited long enough, and forgets idle ones now and then. */
    void tick() {
        long now = clock.getAsLong();
        long delay = properties.flushDelay().toMillis();
        waiting.forEach((campaignId, w) -> {
            boolean due;
            synchronized (w) {
                due = !w.changes.isEmpty() && now - w.since >= delay && now >= w.retryAt;
            }
            // Not while a commit writes the campaign's changes itself (see writeInCommit): it may take its time, and the
            // other campaigns' are due too. The next tick looks again.
            if (due && w.writing.tryLock()) {
                try {
                    write(campaignId, w);
                } finally {
                    w.writing.unlock();
                }
            }
        });
        if (now - forgotAt >= FORGET_EVERY_MS) {
            forgotAt = now;
            forgetIdle();
        }
    }

    /** Forgets the campaigns nobody used for a while that have nothing unwritten; they are read again when needed. */
    void forgetIdle() {
        long idle = properties.campaignIdle().toMillis();
        for (UUID campaignId : store.loaded()) {
            if (hasUnwritten(campaignId) || !order.tryLock(campaignId)) {
                continue;
            }
            try {
                if (!hasUnwritten(campaignId) && store.forget(campaignId, idle)) {
                    waiting.remove(campaignId);
                }
            } finally {
                order.unlock(campaignId);
            }
        }
    }

    /**
     * Writes everything that waits, trying again for a while; true when nothing is left. No longer than that, however
     * many campaigns wait: while the database cannot be reached each takes as long as the wait for a connection, so the
     * others are not tried until it is asked again.
     */
    boolean writeAll(long triesMillis) {
        long until = clock.getAsLong() + triesMillis;
        while (true) {
            for (Map.Entry<UUID, Waiting> entry : waiting.entrySet()) {
                Waiting w = entry.getValue();
                boolean away;
                if (write(entry.getKey(), w)) {
                    continue;
                }
                synchronized (w) {
                    away = w.why == Why.AWAY;
                }
                if (away || clock.getAsLong() >= until) {
                    break;
                }
            }
            if (unwritten() == 0) {
                return true;
            }
            if (clock.getAsLong() >= until) {
                return false;
            }
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
    }

    @Override
    public void start() {
        stopped = false;
        long tick = Math.clamp(properties.flushDelay().toMillis() / 5, 100, 1_000);
        executor = Executors.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("play-state-writer")
                .daemon().factory());
        executor.scheduleWithFixedDelay(() -> {
            try {
                tick();
            } catch (RuntimeException e) {
                LOG.error("Writing the play state failed", e);
            }
        }, tick, tick, TimeUnit.MILLISECONDS);
        running = true;
    }

    @Override
    public void stop() {
        running = false;
        stopped = true;
        if (executor != null) {
            executor.shutdown();
            try {
                executor.awaitTermination(5, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        if (!writeAll(STOP_TRIES_MS)) {
            saveUnwritten();
        }
    }

    /** Saves what could not be written as JSON, to be put back by hand, and says where. */
    private void saveUnwritten() {
        List<Map<String, Object>> things = new ArrayList<>();
        waiting.forEach((campaignId, w) -> {
            synchronized (w) {
                for (Change change : w.changes.values()) {
                    Map<String, Object> thing = new LinkedHashMap<>();
                    thing.put("campaign", campaignId);
                    thing.put("table", change.kind().table().name());
                    thing.put("id", change.id());
                    thing.put("row", change.now() == null ? null : change.now().row());
                    thing.put("children", change.now() == null ? null : change.now().children());
                    things.add(thing);
                }
            }
        });
        Path file = properties.unwrittenDir().resolve("rrpg-unwritten-" + Instant.now().toEpochMilli() + ".json");
        try {
            Files.createDirectories(file.getParent());
            Files.writeString(file, JsonMapper.builder().build().writeValueAsString(things));
            LOG.error("{} changes of the play state could not be written when the server stopped: saved in {}",
                    things.size(), file);
        } catch (IOException | RuntimeException e) {
            LOG.error("{} changes of the play state could not be written when the server stopped, nor saved in {}",
                    things.size(), file, e);
        }
    }

    @Override
    public boolean isRunning() {
        return running;
    }

    /**
     * Stops after the web server (lower phases stop later), once the requests under way finished, and before the
     * database's connections close (when the context is destroyed).
     */
    @Override
    public int getPhase() {
        return WebServerApplicationContext.START_STOP_LIFECYCLE_PHASE - 1024;
    }
}
