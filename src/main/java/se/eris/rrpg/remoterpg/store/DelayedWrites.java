package se.eris.rrpg.remoterpg.store;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.LongSupplier;
import java.util.stream.Stream;

/**
 * The changes written later (see {@link Kind#atOnce}: tokens, walls, objects, floors, drawings, notes, sheets, fog, and
 * what play changes of a map and of the campaign itself, as the turn, the fight and the game time) wait here, per
 * campaign, until the oldest has waited {@link StoreProperties#flushDelay()}; then all of the campaign's are written in
 * one transaction, each thing once with what it is now (a token moved fifty times is one update). So what the database
 * has of a campaign is the campaign as it was at one moment. A commit that writes something at once takes what waits
 * with it, into its own transaction ({@link #intoCommit}), for the same reason, and so that a row that waited is
 * never written after a newer one of the commit's.
 *
 * <p>With them wait the statements of the campaign's logs ({@link #later}: a roll, a line of a fight's log), which
 * are sent in the same transaction, before the rows and in the order they were made. They are not what a thing is
 * now, so each is sent once, and one whose values the database refuses is dropped when found (one by one, below).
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
     * How long a reader of the database waits for a campaign's changes that are being written, to have them in what
     * it reads ({@link #writeWaiting}, {@link #writeForReader}). Not for as long as it takes: the commit that writes
     * them may itself wait for a row the reader's transaction has locked.
     */
    static final long READER_WAITS_MS = 500;

    /** A thing of a campaign: what waits once per thing. */
    private record Key(Kind<?> kind, UUID id) {
    }

    /** What waits of one campaign. Its fields are read and changed while holding it. */
    private static final class Waiting {
        /** Held while writing, so that one campaign's writes follow each other. */
        private final ReentrantLock writing = new ReentrantLock();
        private Map<Key, Change> changes = new LinkedHashMap<>();
        /** What is being written now: still unwritten, until it is. */
        private Map<Key, Change> writingNow = Map.of();
        /** The statements to send with the next save, in the order they came (see {@link #later}). */
        private List<LaterWrite> later = new ArrayList<>();
        /** Those being sent now: still unwritten, until they are. */
        private List<LaterWrite> laterNow = List.of();
        /** When the oldest of {@link #changes} and {@link #later} came. */
        private long since;
        /** When the oldest change of {@link #writingNow} came, while a commit writes it (see {@link #intoCommit}). */
        private long writingSince;
        private int failures;
        /** Whether the last failure was the database not being reached, rather than refusing something. */
        private boolean away;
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
            if (w.changes.isEmpty() && w.later.isEmpty()) {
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
     * A statement of a campaign's logs, to be sent with the campaign's next save (at once when there is no delay),
     * after those that came before it. It waits whatever becomes of the transaction under way, as the log line it
     * keeps is already in memory.
     */
    void later(UUID campaignId, LaterWrite write) {
        Waiting w = waiting.computeIfAbsent(campaignId, _ -> new Waiting());
        synchronized (w) {
            if (w.changes.isEmpty() && w.later.isEmpty()) {
                w.since = clock.getAsLong();
            }
            w.later.add(write);
        }
        if (properties.flushDelay().isZero() || stopped) {
            write(campaignId, w);
        }
    }

    /** A deleted campaign: what waits of it is dropped (the database's cascades took its rows). */
    void deleted(UUID campaignId) {
        Waiting w = waiting.remove(campaignId);
        if (w != null) {
            synchronized (w) {
                w.deleted = true;
                w.changes = new LinkedHashMap<>();
                w.later = new ArrayList<>();
            }
        }
    }

    /**
     * What waits of the campaign, taken to be written in the transaction that is committing {@code changes} to it,
     * some of them at once: what waited first, then the commit's, each thing once with what it is now. The
     * statements that waited are taken too, for the caller to send first ({@link #takenLater}). The caller holds the
     * campaign's turn, and tells how the transaction ended with {@link #committed} or {@link #notCommitted}, on this
     * thread: until then nothing else writes the campaign's changes.
     */
    List<Change> intoCommit(UUID campaignId, List<Change> changes) {
        Waiting w = waiting.computeIfAbsent(campaignId, _ -> new Waiting());
        w.writing.lock();
        Map<Key, Change> all;
        synchronized (w) {
            all = new LinkedHashMap<>(w.changes);
            w.writingNow = w.changes;
            w.laterNow = w.later;
            w.writingSince = w.since;
            w.changes = new LinkedHashMap<>();
            w.later = new ArrayList<>();
        }
        for (Change change : changes) {
            all.merge(new Key(change.kind(), change.id()), change, Change::then);
        }
        return List.copyOf(all.values());
    }

    /**
     * The statements {@link #intoCommit} took of the campaign, for the committing transaction to send before its
     * rows: a map or a fight they tell of may be deleted by those.
     */
    List<LaterWrite> takenLater(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null || !w.writing.isHeldByCurrentThread()) {
            return List.of();
        }
        synchronized (w) {
            return List.copyOf(w.laterNow);
        }
    }

    /** The transaction that took what waited of the campaign {@link #intoCommit} has committed: it is written. */
    void committed(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w != null && w.writing.isHeldByCurrentThread()) {
            written(campaignId, w);
            w.writing.unlock();
        }
    }

    /**
     * The transaction that took what waited of the campaign {@link #intoCommit} did not commit: it waits again, as
     * long as it had.
     */
    void notCommitted(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null || !w.writing.isHeldByCurrentThread()) {
            return;
        }
        synchronized (w) {
            if ((!w.writingNow.isEmpty() || !w.laterNow.isEmpty()) && !w.deleted) {
                Map<Key, Change> back = new LinkedHashMap<>(w.writingNow);
                w.changes.forEach((key, change) -> back.merge(key, change, Change::then));
                w.changes = back;
                w.later = inFront(w.laterNow, w.later);
                w.since = w.writingSince;
            }
            w.writingNow = Map.of();
            w.laterNow = List.of();
        }
        w.writing.unlock();
    }

    /** Writes what waits of the campaign now, whatever the delay; false when it failed (it waits again then). */
    boolean writeNow(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        return w == null || write(campaignId, w);
    }

    /**
     * Writes what waits of the campaign now, for somebody about to read its rows in the database. What is being
     * written just then is waited for, but only for {@link #READER_WAITS_MS}.
     */
    void writeForReader(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w != null) {
            writeWithin(campaignId, w, READER_WAITS_MS);
        }
    }

    /**
     * Writes what waits of the campaigns that have a change of the kind waiting, for somebody about to read the
     * kind's rows of all campaigns in the database (see {@link #writeForReader}).
     */
    void writeWaiting(Kind<?> kind) {
        waiting.forEach((campaignId, w) -> {
            boolean has;
            synchronized (w) {
                has = Stream.concat(w.changes.keySet().stream(), w.writingNow.keySet().stream())
                        .anyMatch(key -> key.kind() == kind);
            }
            if (has) {
                writeWithin(campaignId, w, READER_WAITS_MS);
            }
        });
    }

    /** Writes what waits of the campaign, unless somebody else is still writing it after {@code waitMillis}. */
    private void writeWithin(UUID campaignId, Waiting w, long waitMillis) {
        try {
            if (w.writing.tryLock(waitMillis, TimeUnit.MILLISECONDS)) {
                try {
                    write(campaignId, w);
                } finally {
                    w.writing.unlock();
                }
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** Whether anything of the campaign waits to be written, or is being written. */
    public boolean hasUnwritten(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null) {
            return false;
        }
        synchronized (w) {
            return !w.changes.isEmpty() || !w.writingNow.isEmpty() || !w.later.isEmpty() || !w.laterNow.isEmpty();
        }
    }

    /** How many things wait to be written, of all campaigns. */
    public int unwritten() {
        int count = 0;
        for (Waiting w : waiting.values()) {
            synchronized (w) {
                count += w.changes.size() + w.writingNow.size() + w.later.size() + w.laterNow.size();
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
            List<LaterWrite> statements;
            long batchSince;
            boolean isolate;
            synchronized (w) {
                if (w.deleted || w.changes.isEmpty() && w.later.isEmpty()) {
                    return true;
                }
                batch = w.changes;
                statements = w.later;
                batchSince = w.since;
                isolate = w.failures >= ISOLATE_AFTER && !w.away;
                w.changes = new LinkedHashMap<>();
                w.later = new ArrayList<>();
                w.writingNow = batch;
                w.laterNow = statements;
            }
            if (isolate) {
                return writeOneByOne(campaignId, w, statements, batch, batchSince);
            }
            try {
                transaction.executeWithoutResult(_ -> {
                    // The logs' statements first, as in a commit that writes at once (see takenLater).
                    if (!statements.isEmpty()) {
                        writer.send(statements);
                    }
                    if (!batch.isEmpty()) {
                        writer.write(campaignId, batch.values(), false);
                    }
                });
                written(campaignId, w);
                return true;
            } catch (RuntimeException e) {
                boolean away = DatabaseAway.is(e);
                synchronized (w) {
                    boolean wasAway = w.away;
                    if (!waitAgain(w, statements, batch, batchSince, away)) {
                        return false;
                    }
                    if (!away) {
                        LOG.warn("Writing {} changes of campaign {} failed ({} times in a row); tried again later",
                                batch.size() + statements.size(), campaignId, w.failures, e);
                    } else if (!wasAway) {
                        // Once per time it is away, and without the trace: every campaign in play says the same.
                        LOG.warn("The database cannot be reached: the changes of campaign {} wait, and are tried "
                                + "again until it can ({})", campaignId, e.toString());
                    }
                }
                return false;
            }
        } finally {
            w.writing.unlock();
        }
    }

    /**
     * Writes the changes each in its own transaction, deletions first, in the order {@link RowWriter} writes them, so
     * that one the database refuses does not hold back the others; those that fail wait again. Before them the logs'
     * statements, each in its own transaction too. One whose values the database refuses is dropped: unlike a thing's
     * row, which a later change may put right, it would be refused for good (its fight is gone, say). After one that
     * fails otherwise the rest wait with it, to be sent in their order.
     */
    private boolean writeOneByOne(UUID campaignId, Waiting w, List<LaterWrite> statements, Map<Key, Change> batch,
                                  long batchSince) {
        List<LaterWrite> unsent = new ArrayList<>();
        for (LaterWrite statement : statements) {
            if (!unsent.isEmpty()) {
                unsent.add(statement);
                continue;
            }
            try {
                transaction.executeWithoutResult(_ -> writer.send(List.of(statement)));
            } catch (DataIntegrityViolationException e) {
                LOG.error("The database refuses a line of the logs of campaign {}; it is dropped, the campaign's "
                        + "other changes are written", campaignId, e);
            } catch (RuntimeException e) {
                unsent.add(statement);
                LOG.error("Writing a line of the logs of campaign {} failed; it waits, with those after it",
                        campaignId, e);
            }
        }
        Map<Key, Change> failed = new LinkedHashMap<>();
        for (Map.Entry<Key, Change> entry : inWriteOrder(batch)) {
            Change change = entry.getValue();
            try {
                transaction.executeWithoutResult(_ -> writer.write(campaignId, List.of(change), false));
            } catch (RuntimeException e) {
                failed.put(entry.getKey(), change);
                LOG.error("Writing the {} {} of campaign {} failed; it waits, the campaign's other changes are "
                        + "written", change.kind(), change.id(), campaignId, e);
            }
        }
        if (failed.isEmpty() && unsent.isEmpty()) {
            written(campaignId, w);
            return true;
        }
        synchronized (w) {
            if (waitAgain(w, unsent, failed, batchSince, false)) {
                LOG.warn("{} of {} changes of campaign {} failed ({} times in a row); tried again later",
                        failed.size() + unsent.size(), batch.size() + statements.size(), campaignId, w.failures);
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
        boolean wasAway;
        synchronized (w) {
            wasAway = w.away;
            w.writingNow = Map.of();
            w.laterNow = List.of();
            w.failures = 0;
            w.away = false;
        }
        if (wasAway) {
            LOG.info("The database can be reached again: the changes of campaign {} are written", campaignId);
        }
    }

    /**
     * What failed to be written waits again, in front of what came meanwhile, which is newer; false when the campaign
     * was deleted meanwhile, which drops it. {@code away}: the database could not be reached. Called holding
     * {@code w}.
     */
    private boolean waitAgain(Waiting w, List<LaterWrite> unsent, Map<Key, Change> unwritten, long since,
                              boolean away) {
        w.writingNow = Map.of();
        w.laterNow = List.of();
        if (w.deleted) {
            return false;
        }
        Map<Key, Change> back = new LinkedHashMap<>(unwritten);
        w.changes.forEach((key, change) -> back.merge(key, change, Change::then));
        w.changes = back;
        w.later = inFront(unsent, w.later);
        w.since = since;
        w.failures++;
        w.away = away;
        w.retryAt = clock.getAsLong() + Math.min(60_000, 500L << Math.min(w.failures, 7));
        return true;
    }

    /** The statements that were not sent, in front of those that came meanwhile. */
    private static List<LaterWrite> inFront(List<LaterWrite> unsent, List<LaterWrite> cameMeanwhile) {
        List<LaterWrite> all = new ArrayList<>(unsent);
        all.addAll(cameMeanwhile);
        return all;
    }

    /** Writes the campaigns whose oldest change waited long enough, and forgets idle ones now and then. */
    void tick() {
        long now = clock.getAsLong();
        long delay = properties.flushDelay().toMillis();
        waiting.forEach((campaignId, w) -> {
            boolean due;
            synchronized (w) {
                due = (!w.changes.isEmpty() || !w.later.isEmpty()) && now - w.since >= delay && now >= w.retryAt;
            }
            // Not while a commit writes the campaign's changes itself (see intoCommit): it may take its time, and the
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

    /** Writes everything that waits, trying again for a while; true when nothing is left. */
    boolean writeAll(long triesMillis) {
        long until = clock.getAsLong() + triesMillis;
        while (true) {
            waiting.forEach(this::write);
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
                for (LaterWrite statement : w.later) {
                    Map<String, Object> thing = new LinkedHashMap<>();
                    thing.put("campaign", campaignId);
                    thing.put("statement", statement.sql());
                    thing.put("values", statement.args().stream().map(a -> a == null ? null : a.toString()).toList());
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
