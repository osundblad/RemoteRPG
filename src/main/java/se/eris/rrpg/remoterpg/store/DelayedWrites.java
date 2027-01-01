package se.eris.rrpg.remoterpg.store;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.SmartLifecycle;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.store.Unwritten.Attempt;
import se.eris.rrpg.remoterpg.store.Unwritten.OfCampaign;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.BiPredicate;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.function.LongSupplier;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

/**
 * The changes written later (see {@link Kind#atOnce}: tokens, walls, objects, floors, drawings, notes, sheets, fog, and
 * what play changes of a campaign and a map, as the game time and the turn). A commit leaves its changes here, by
 * campaign, until the oldest has waited {@link StoreProperties#flushDelay()}; then all of the campaign's are written in
 * one transaction, each thing once with what it is now (a token moved fifty times is one update). So what the database
 * has of a campaign is the campaign as it was at one moment, but for what it refuses (below). A commit that writes
 * something at once takes what waits with it, into its own transaction ({@link #writeInCommit}), for the same reason,
 * and so that a row that waited is never written after a newer one of the commit's. Only what is written at once can
 * make the commit fail: any of the rest that the database refuses is left out of it, and waits.
 *
 * <p>With them wait the statements of the campaign's logs ({@link #later}: a roll, a line of a fight's log), which
 * are sent in the same transaction, before the rows and in the order they were made. They are not what a thing is
 * now, so each is sent once, and one whose values the database refuses is dropped when found. Many of them go in several
 * transactions ({@link #STATEMENTS_AT_ONCE}), between which the other campaigns have their turns, so that none waits
 * for another's long log. A campaign with as many as one transaction sends is written without waiting the delay, and
 * so is each with any once all have half of {@link #logsOfAll} together, so that they do not pile up while the database
 * takes them; a campaign whose changes it refuses has its logs sent by themselves then. While it does not, only so many
 * are kept ({@link #LOGS_OF_ONE}). Who reads the logs in the database has them sent first, by themselves ({@link #sendLogs}).
 *
 * <p>One thread writes all campaigns, so no campaign may keep it from the others for long: of those due the one whose
 * turn takes the least goes first ({@link Waiting#cost}), looked at anew every {@link #ROUND_MS}, and a turn spends
 * only {@link #LOGS_TAKE_MS} on the logs, however slow a statement of theirs is. So one that takes long, or many that
 * do, wait mostly for each other.
 *
 * <p>What fails to be written waits again and is tried again a little later, so a campaign never goes from memory with
 * anything unwritten. After {@link #ISOLATE_AFTER} failures in a row those the database refuses are looked for, by
 * halves within one transaction ({@link #writeButTheRefused}): they keep waiting (and are logged) while the rest are
 * written. Not so while the database cannot be reached at all ({@link DatabaseAway}): then the campaign's changes wait
 * together until it can.
 *
 * <p>When the server stops, everything is written after the last request. What cannot be written then is saved as JSON
 * in {@link StoreProperties#unwrittenDir()} rather than lost, and put back at the next start
 * ({@link UnwrittenRestore}). To tell then whether the database still has the campaign as it was, each save has an id,
 * written with it.
 */
@Slf4j
@Component
public class DelayedWrites implements SmartLifecycle {

    /** How often a campaign that idles is looked for. */
    private static final long FORGET_EVERY_MS = 30_000;
    /** So many of the saves nobody knows the end of are remembered of a campaign, the latest. */
    private static final int MAYBE_AT_MOST = 20;
    /** How long the stop tries to write what waits. */
    static final long STOP_TRIES_MS = 15_000;
    /** How long asking a database that does not answer may take: the pool's wait, and that for its answer. */
    private static final long PING_TAKES_MS = 4_000;
    /** How long the stop waits for whoever writes a campaign's changes just then, before it goes on to the next. */
    private static final long STOP_WAITS_MS = 2_000;
    /** How long after a failure at most a campaign's changes are tried again: what comes meanwhile waits as long. */
    static final long RETRY_AT_MOST_MS = 30_000;
    /** After this many failures in a row those of a campaign's changes that fail are looked for. */
    static final int ISOLATE_AFTER = 3;
    /**
     * How long a commit waits for the campaign's changes that are being written just then, holding the campaign's turn;
     * longer than their transaction waits for a row another has locked ({@link StoreProperties#lockWait}), but not for
     * a database that does not answer: everybody's changes to the campaign wait meanwhile.
     */
    static final long COMMIT_WAITS_MS = 4_000;
    /** How long the writer waits for an answer of the database to a statement, before it takes it as away. */
    static final int ANSWER_WAITS_MS = 10_000;
    /** How many of the logs' statements one transaction sends at most, */
    static final int STATEMENTS_AT_ONCE = 1_000;
    /** and about how many bytes of them. */
    static final int STATEMENT_BYTES_AT_ONCE = 1_000_000;
    /** So many of them are sent together, and then it is looked whether there is time for more: */
    static final int STATEMENTS_TOGETHER = 100;
    /** how long a transaction goes on sending them. The rest waits for the campaign's next turn. */
    static final long LOGS_TAKE_MS = 1_000;
    /** After so long the writer looks anew whose turn is next. */
    static final long ROUND_MS = 500;
    /** How often it is said at most that the logs have no room. */
    static final long SAY_FULL_EVERY_MS = 300_000;
    /** About how many bytes of one campaign's log statements wait at most: what comes then is not kept, */
    static final long LOGS_OF_ONE = 4_000_000;
    /**
     * and of all campaigns' together, unless set ({@link StoreProperties#logsInMemory}): the server's memory is for the
     * play state, which has to outlast an outage.
     */
    static final long LOGS_OF_ALL = 32L * 1024 * 1024;
    /**
     * About how many bytes of a campaign's are kept however much waits of the others, so that they cannot use up its
     * share:
     */
    static final long LOGS_OF_EACH = 250_000;
    /**
     * The logs in the file of what could not be written at a stop have at most one character for so many bytes of the
     * memory the app may use: making the file, and reading it at the next start, takes several bytes for each.
     */
    private static final int LOGS_PART_OF_MEMORY = 8;
    /** However much memory there is: the file is made and read as one text, and this is a quarter of the longest one. */
    private static final long MOST_LOGS_IN_FILE = 1L << 29;
    /**
     * but not once all have twice what they may have together, however many campaigns there are. About how many of a
     * campaign's are kept even then, so that a table that has rolled a few times only is never
     * refused for what others have: no more than the campaign itself takes in memory.
     */
    static final long LOGS_ALWAYS = 50_000;
    /** How long a reader of the logs waits for their statements to be sent; then it reads what the database has. */
    static final long READER_WAITS_MS = 500;
    /** How long somebody who changes the logs in the database waits for that; then the change is refused. */
    static final long LOGS_CHANGE_WAITS_MS = 3_000;
    /** How long after the logs' statements could not be sent a reader of the logs tries again. */
    static final long LOGS_RETRY_MS = 5_000;

    /** A thing of a campaign: what waits once per thing. */
    record Key(Kind<?> kind, UUID id) {

        static Key of(Change change) {
            return new Key(change.kind(), change.id());
        }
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

    /** What is taken to be written, when the oldest of it came, and whether some of it hurries (see {@link #soon}). */
    private record Batch(Map<Key, Change> changes, List<LaterWrite> statements, long since, boolean soon) {

        private static final Batch NOTHING = new Batch(Map.of(), List.of(), 0, false);

        boolean isEmpty() {
            return changes.isEmpty() && statements.isEmpty();
        }

        int size() {
            return changes.size() + statements.size();
        }
    }

    /** What a transaction that writes what it can has left out so far, to wait again once it has committed. */
    private static final class Left {
        private final Map<Key, Change> changes = new LinkedHashMap<>();
        private final List<LaterWrite> statements = new ArrayList<>();
        /** Those of the changes the database refuses. */
        private final Set<Key> refused = new LinkedHashSet<>();
        /** Those of them whose id another campaign's row has, and which were not refused before. */
        private final List<Key> taken = new ArrayList<>();
        /** How many statements were dropped, as the database refuses them, and why the first was. */
        private int dropped;
        private @Nullable RuntimeException whyDropped;
        /** Why something was left out that had not been refused before; null when nothing was. */
        private @Nullable Why why;
        /** Whether nothing more is tried: a lock was waited for in vain, or somebody waits to write the campaign. */
        private boolean over;

        private boolean isEmpty() {
            return changes.isEmpty() && statements.isEmpty();
        }

        /** Whether all went well: at most some statements are left, as there was no time for them. */
        boolean isFine() {
            return changes.isEmpty() && why == null && !over;
        }

        private void busy() {
            why = Why.BUSY;
            over = true;
        }
    }

    /**
     * A save that has written all it can, and may commit: its id, how many of the first {@code statements} that waited
     * it sent, and what it left out.
     */
    private record Save(UUID id, int statements, Left left) {
    }

    /** What waits of one campaign. Its fields are read and changed while holding it. */
    private static final class Waiting {
        /** Held while writing, so that one campaign's writes follow each other. */
        private final ReentrantLock writing = new ReentrantLock();
        /** How many commits wait for that: whoever writes in between lets them go first. */
        private final AtomicInteger commits = new AtomicInteger();
        private Map<Key, Change> changes = new LinkedHashMap<>();
        /** The statements to send with the next save, in the order they came (see {@link #later}). */
        private List<LaterWrite> statements = new ArrayList<>();
        /** When the oldest of these came. */
        private long since;
        /** Whether some of these are to be written as soon as they can be (see {@link #soon}). */
        private boolean soon;
        /** When what is being written was taken, and whether that was all that waited. */
        private long takenAt;
        private boolean tookAll;
        /** What changed before this is written, but for what the database refuses. */
        private long savedUntil;
        /** About how many bytes of statements there are, those being sent too. */
        private long logBytes;
        /** About how long, in milliseconds, its latest turns took: the latest, or half of what it was before. */
        private long took;
        /** When its latest turn ended. */
        private long turnAt;
        /** What is being written now: still unwritten, until it is. */
        private Batch now = Batch.NOTHING;
        /** What the commit that writes now left out. */
        private Left left = new Left();
        /** Those the database refused when last tried: a commit does not try them again, unless they changed since. */
        private final Set<Key> refused = new LinkedHashSet<>();
        private int failures;
        /** Why the last write failed; null when it did not. */
        private @Nullable Why why;
        private long retryAt;
        /** Until when a reader of the logs does not try to send their statements. */
        private long logsRetryAt;
        private boolean deleted;
        /**
         * Whether what was not written is in a file, as the server stops: no save may commit any more that the file
         * does not name, or it could not be put back.
         */
        private boolean inFile;
        /** The save under way, once it may commit; null when there is none. */
        private @Nullable Save attempt;
        /** The saves since the last that did commit of which nobody knows whether they did: the answer never came. */
        private final Deque<Attempt> maybe = new ArrayDeque<>();

        /** The save under way ended with an answer, or without: then nobody knows whether the database has it. */
        private @Nullable UUID attemptEnded(boolean committed) {
            Save ended = attempt;
            attempt = null;
            if (committed) {
                maybe.clear();
            } else if (ended != null) {
                // Whoever made that commit was told that it failed, and the campaign is played on from before it
                maybe.addLast(new Attempt(ended.id(), ended.statements(), Set.of()));
                if (maybe.size() > MAYBE_AT_MOST) {
                    maybe.removeFirst();
                }
            }
            return ended == null ? null : ended.id();
        }

        /** Whether statements of its logs wait, those being sent now included. */
        private boolean hasLogs() {
            return !statements.isEmpty() || !now.statements().isEmpty();
        }

        private boolean isEmpty() {
            return changes.isEmpty() && statements.isEmpty();
        }

        /**
         * About how long its next turn takes, in milliseconds, as the latest did and by how much there is: some 30 rows
         * a millisecond.
         */
        private long cost() {
            return took + (changes.size() + Math.min(statements.size(), STATEMENTS_AT_ONCE)) / 30;
        }

        /** Whether its logs would pile up: as many wait as one transaction sends, or {@code all} campaigns' do. */
        private boolean logsPileUp(boolean all) {
            return !statements.isEmpty() && (statements.size() >= STATEMENTS_AT_ONCE
                    || logBytes >= STATEMENT_BYTES_AT_ONCE || all);
        }

        /** Whether it is to be written now: the oldest has waited the delay, some hurry, or the logs would pile up. */
        private boolean isDue(long at, long delay, boolean all) {
            return !isEmpty() && (soon || at - since >= delay || logsPileUp(all)) && at >= retryAt;
        }

        /** Whether its logs are to be sent now by themselves, as its changes wait only because some were refused. */
        private boolean onlyLogsAreDue(long at, boolean all) {
            return at < retryAt && why == Why.REFUSED && at >= logsRetryAt && logsPileUp(all);
        }

        /** Takes the changes that wait, to be written, with as many of the statements as go at once if {@code logs}. */
        private Batch take(boolean logs, long at) {
            now = new Batch(changes, logs ? takeStatements() : List.of(), since, soon);
            takenAt = at;
            soon = false;
            tookAll = statements.isEmpty();
            changes = new LinkedHashMap<>();
            return now;
        }

        private List<LaterWrite> takeStatements() {
            int count = 0;
            for (long bytes = 0; count < Math.min(statements.size(), STATEMENTS_AT_ONCE)
                    && bytes < STATEMENT_BYTES_AT_ONCE; count++) {
                bytes += statements.get(count).bytes();
            }
            List<LaterWrite> taken = List.copyOf(statements.subList(0, count));
            statements = new ArrayList<>(statements.subList(count, statements.size()));
            return taken;
        }

        /** What was taken and is not written waits again, in front of what came meanwhile, which is newer. */
        private void waitAgain(Map<Key, Change> unwritten, List<LaterWrite> unsent) {
            long from = now.isEmpty() ? since : now.since();
            boolean hurry = now.soon();
            now = Batch.NOTHING;
            if (deleted || unwritten.isEmpty() && unsent.isEmpty()) {
                return;
            }
            Map<Key, Change> back = new LinkedHashMap<>(unwritten);
            changes.forEach((key, change) -> back.merge(key, change, Change::then));
            changes = back;
            List<LaterWrite> all = new ArrayList<>(unsent);
            all.addAll(statements);
            statements = all;
            since = from;
            soon |= hurry;
        }

        /**
         * Since when something has waited that the database does not refuse by itself: what was done since is lost if
         * the server stops without a word; {@link Long#MAX_VALUE} when nothing has. A change it refuses keeps
         * {@link #since} as it was while all else is written, so the latest save counts too.
         */
        private long unsavedSince() {
            boolean unsaved = hasLogs() || !refused.containsAll(changes.keySet())
                    || !refused.containsAll(now.changes().keySet());
            long oldest = Math.min(isEmpty() ? Long.MAX_VALUE : since, now.isEmpty() ? Long.MAX_VALUE : now.since());
            return unsaved ? Math.max(oldest, savedUntil) : Long.MAX_VALUE;
        }

        private void failed(Why reason, long at) {
            failures++;
            why = reason;
            retryAt = at + Math.min(RETRY_AT_MOST_MS, 500L << Math.min(failures, 7));
        }
    }

    private final RowWriter writer;
    private final PlatformTransactionManager transactions;
    private final TransactionTemplate transaction;
    private final CampaignStore store;
    private final CampaignOrder order;
    private final StoreProperties properties;
    private final LongSupplier clock;
    private final DatabaseWatch database;
    private final ConcurrentMap<UUID, Waiting> waiting = new ConcurrentHashMap<>();
    /** The id of each campaign's latest save, as the database has it for all this server knows. */
    private final ConcurrentMap<UUID, UUID> saves = new ConcurrentHashMap<>();
    /** The version of the database's tables; null before the start. */
    private volatile @Nullable String schema;
    /** So that readers of many campaigns' logs, who may hold a connection each, never ask for as many more. */
    private final Semaphore readers = new Semaphore(4);
    /** About how many bytes of the logs' statements there are, of all campaigns. */
    private final AtomicLong logBytes = new AtomicLong();
    /** When it was last said that there is no room for more. */
    private final AtomicLong saidFullAt = new AtomicLong();
    private ScheduledExecutorService executor;
    private volatile boolean running;
    /** Whether the writer was asked to look at once, and has not yet. */
    private final AtomicBoolean woken = new AtomicBoolean();
    /** About how many bytes of all campaigns' log statements wait before each keeps only {@link #LOGS_OF_EACH}. */
    private final long logsOfAll;
    /** After the stop, changes are written once they commit. */
    private volatile boolean stopped;
    /** Until when the stop tries to write. */
    private volatile long stopUntil;
    private long forgotAt;
    /** For how long (ms) the campaigns that are not late go first, as a late one had a turn; the writer's alone. */
    private long owed;

    @Autowired
    public DelayedWrites(RowWriter writer, PlatformTransactionManager transactions, CampaignStore store,
                         CampaignOrder order, StoreProperties properties, DatabaseWatch database) {
        this(writer, transactions, store, order, properties, System::currentTimeMillis, database);
    }

    DelayedWrites(RowWriter writer, PlatformTransactionManager transactions, CampaignStore store, CampaignOrder order,
                  StoreProperties properties, LongSupplier clock) {
        this(writer, transactions, store, order, properties, clock, new DatabaseWatch());
    }

    DelayedWrites(RowWriter writer, PlatformTransactionManager transactions, CampaignStore store, CampaignOrder order,
                  StoreProperties properties, LongSupplier clock, DatabaseWatch database) {
        this.database = database;
        this.writer = writer;
        this.transactions = transactions;
        // Its own transaction, also when called after a commit, while the committed one is still bound.
        this.transaction = ownTransaction();
        this.store = store;
        this.order = order;
        this.properties = properties;
        this.logsOfAll = properties.logsInMemory().toBytes();
        this.clock = clock;
    }

    private TransactionTemplate ownTransaction() {
        TransactionTemplate own = new TransactionTemplate(transactions);
        own.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return own;
    }

    /** The transaction to write in: at the stop it fails once the time is up, however many statements it sends. */
    private TransactionTemplate transaction() {
        if (!stopped) {
            return transaction;
        }
        TransactionTemplate limited = ownTransaction();
        limited.setTimeout((int) Math.ceilDiv(stopHas(STOP_TRIES_MS), 1_000));
        return limited;
    }

    /** How long, in milliseconds, something may take at the stop, at most {@code most}: a second at least. */
    private long stopHas(long most) {
        return Math.clamp(stopUntil - clock.getAsLong(), 1_000, most);
    }

    /** Changes of a campaign that committed, to be written (at once when there is no delay). */
    void changed(UUID campaignId, List<Change> changes) {
        add(campaignId, w -> {
            for (Change change : changes) {
                Key key = Key.of(change);
                w.changes.merge(key, change, Change::then);
                w.refused.remove(key); // as it is now it may be written
            }
        });
    }

    /**
     * What just {@link #changed} is written as soon as it can be, with all that waits of the campaign: right away, or
     * once the database is back. Nobody waits for that.
     */
    void soon(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null) {
            return;
        }
        synchronized (w) {
            w.soon = !w.isEmpty();
            if (!w.now.isEmpty()) { // the writer was quicker, and may fail
                w.now = new Batch(w.now.changes(), w.now.statements(), w.now.since(), true);
            }
            if (w.why == Why.REFUSED) {
                w.retryAt = 0; // it is not what the database refused
            }
        }
        wake();
    }

    /**
     * A statement of a campaign's logs, to be sent with the campaign's next save (at once when there is no delay),
     * after those that came before it. It waits whatever becomes of the transaction under way, as the log line it
     * keeps is already in memory. False when too many wait already (the database is away for long): it is not kept.
     */
    boolean later(UUID campaignId, LaterWrite write) {
        return later(campaignId, write, 1);
    }

    /**
     * {@link #later(UUID, LaterWrite)}, for a roll: when many wait, of which there may be any number, it leaves a
     * quarter of the room to the campaign's fights.
     */
    boolean laterRoll(UUID campaignId, LaterWrite write) {
        return later(campaignId, write, 0.75);
    }

    private boolean later(UUID campaignId, LaterWrite write, double room) {
        boolean[] kept = new boolean[1];
        add(campaignId, w -> {
            long bytes = write.bytes();
            long ofOne = w.logBytes + bytes;
            long ofAll = logBytes.get() + bytes;
            if (ofOne > LOGS_OF_ONE * room || ofOne > LOGS_OF_EACH * room && ofAll > logsOfAll
                    || ofOne > LOGS_ALWAYS * room && ofAll > 2 * logsOfAll) {
                sayFull(campaignId);
                return;
            }
            w.statements.add(write);
            w.logBytes += bytes;
            logBytes.addAndGet(bytes);
            kept[0] = true;
        });
        return kept[0];
    }

    /** Counts the campaign's statements again, once some of them were sent, or dropped. Called holding {@code w}. */
    private void countLogs(Waiting w) {
        long bytes = Stream.concat(w.now.statements().stream(), w.statements.stream()).mapToLong(LaterWrite::bytes)
                .sum();
        logBytes.addAndGet(bytes - w.logBytes);
        w.logBytes = bytes;
    }

    /** Once in a while for all campaigns together: anybody can roll on and on. */
    private void sayFull(UUID campaignId) {
        long now = clock.getAsLong();
        long said = saidFullAt.get();
        if (now - said >= SAY_FULL_EVERY_MS && saidFullAt.compareAndSet(said, now)) {
            log.error("Too much of the logs waits to be written, of campaign {} among others maybe: what comes until "
                    + "it is, is not kept", campaignId);
        }
    }

    /** Within the map's own step: whoever comes without the campaign's turn (a roll) never adds to one just let go. */
    private void add(UUID campaignId, Consumer<Waiting> what) {
        Waiting to = waiting.compute(campaignId, (_, known) -> {
            Waiting w = known == null ? new Waiting() : known;
            synchronized (w) {
                if (w.isEmpty()) {
                    w.since = clock.getAsLong();
                }
                what.accept(w);
            }
            return w;
        });
        wakeWhenLogsPileUp(to);
        // A commit under way on this thread writes it itself
        if ((properties.flushDelay().isZero() || stopped) && !to.writing.isHeldByCurrentThread()) {
            writeAllOf(campaignId, to, stopped ? STOP_WAITS_MS : Long.MAX_VALUE);
        }
    }

    /** Whether the logs of all campaigns together take half the room there is: then none waits the delay. */
    private boolean allLogsPileUp() {
        return logBytes.get() >= logsOfAll / 2;
    }

    /** Has the writer look at once, rather than at its next tick, when the logs would pile up until then. */
    private void wakeWhenLogsPileUp(Waiting w) {
        long now = clock.getAsLong();
        boolean all = allLogsPileUp();
        synchronized (w) {
            if (!w.logsPileUp(all) || now < w.retryAt && !w.onlyLogsAreDue(now, all)) {
                return;
            }
        }
        wake();
    }

    private void wake() {
        if (running && woken.compareAndSet(false, true)) {
            try {
                executor.execute(() -> {
                    woken.set(false);
                    tickOrLog();
                });
            } catch (RejectedExecutionException e) {
                woken.set(false); // the server stops, and writes everything then
            }
        }
    }

    private void tickOrLog() {
        try {
            tick();
        } catch (RuntimeException e) {
            log.error("Writing the play state failed", e);
        }
    }

    /**
     * A deleted campaign: what waits of it is dropped (the database's cascades took its rows). Its deletion may hold
     * its changes ({@link #startCommit}), which ends with this: so nothing of it is written after its rows went.
     */
    void deleted(UUID campaignId) {
        saves.remove(campaignId);
        Waiting w = waiting.remove(campaignId);
        if (w == null) {
            return;
        }
        synchronized (w) {
            w.deleted = true;
            w.changes = new LinkedHashMap<>();
            w.statements = new ArrayList<>();
            w.now = Batch.NOTHING;
            countLogs(w);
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
        w.commits.incrementAndGet();
        try {
            if (!lock(w, COMMIT_WAITS_MS)) {
                throw new CannotAcquireLockException("The changes of campaign " + campaignId
                        + " are still being written");
            }
        } finally {
            w.commits.decrementAndGet();
        }
    }

    /** Whether this thread may write the campaign's changes now; {@code Long.MAX_VALUE} waits as long as it takes. */
    private static boolean lock(Waiting w, long waitMillis) {
        if (waitMillis == Long.MAX_VALUE) {
            w.writing.lock();
            return true;
        }
        try {
            return w.writing.tryLock(waitMillis, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    /**
     * Writes the changes of the commit that {@link #startCommit started} in its transaction, with what waited of the
     * campaign, each thing once with what it is now: the logs' statements (as many as go at once), then the changes
     * written {@code atOnce}, which fail the commit when they cannot be written, then what waited and the commit's
     * {@code later} changes. Any of the statements and of these the database refuses is left out and waits again, as
     * it would have without this commit: nobody may keep a campaign from being changed by leaving something in it that
     * cannot be written.
     */
    void writeInCommit(UUID campaignId, List<Change> atOnce, List<Change> later) {
        Waiting w = waiting.get(campaignId);
        Batch batch;
        Set<Key> known;
        synchronized (w) {
            if (w.isEmpty()) {
                w.since = clock.getAsLong();
            }
            batch = w.take(true, clock.getAsLong());
            known = new LinkedHashSet<>(w.refused);
        }
        Set<Key> skipped = new LinkedHashSet<>(known);
        writer.waitBrieflyForLocks();
        Left left = new Left();
        sendWhatCanBe(campaignId, batch.statements(), left, () -> false);
        Map<Key, Change> rest = new LinkedHashMap<>(batch.changes());
        List<Change> first = new ArrayList<>();
        for (Change change : atOnce) {
            Change waited = rest.remove(Key.of(change));
            first.add(waited == null ? change : waited.then(change));
        }
        if (!first.isEmpty()) {
            writer.write(campaignId, first, true);
        }
        for (Change change : later) {
            rest.merge(Key.of(change), change, Change::then);
            skipped.remove(Key.of(change));
        }
        for (Key key : skipped) {
            Change change = rest.remove(key);
            if (change != null) {
                left.changes.put(key, change);
                left.refused.add(key);
            }
        }
        writeButTheRefused(campaignId, inWriteOrder(rest), known, left, () -> false);
        sayTaken(campaignId, left);
        synchronized (w) {
            w.left = left;
        }
        lastOfSave(campaignId, w, batch.statements().size(), left);
    }

    /**
     * The save under way has written all it can, and may commit: of what it was to write, {@code statements} of the
     * logs among it, it left out what is {@code left}.
     */
    private void lastOfSave(UUID campaignId, Waiting w, int statements, Left left) {
        UUID save = UUID.randomUUID();
        synchronized (w) {
            if (w.inFile) {
                throw new IllegalStateException("The changes of campaign " + campaignId + " are in a file by now");
            }
            w.attempt = new Save(save, statements - left.statements.size(), left);
        }
        writer.saved(campaignId, save);
    }

    /** The save under way has committed. Called holding {@code w}. */
    private void saveCommitted(UUID campaignId, Waiting w) {
        UUID save = w.attemptEnded(true);
        if (save != null && !w.deleted) {
            saves.put(campaignId, save);
        }
    }

    /**
     * Writes the changes, in this order, in the transaction under way, but those the database refuses, which are
     * {@code left}. They are found by halves: all are tried together, and when they are refused each half by itself,
     * so that one among thousands takes a few steps. Another transaction's lock is waited for once only, and then the
     * rest is left; so it is, between two steps, when {@code giveWay} says that somebody waits for the campaign's
     * writing. Those whose id another campaign's row has the writer tells itself, however many, in one step. Fails when
     * the database cannot be reached.
     */
    private void writeButTheRefused(UUID campaignId, List<Change> changes, Set<Key> refusedBefore, Left left,
                                    BooleanSupplier giveWay) {
        if (changes.isEmpty()) {
            return;
        }
        if (!left.over) {
            RuntimeException failure = whyNot(() -> leaveTaken(writer.writeOrLeave(campaignId, changes),
                    refusedBefore, left));
            if (failure == null) {
                return;
            }
            if (Why.of(failure) == Why.BUSY) {
                left.busy();
            } else if (changes.size() > 1) {
                int half = changes.size() / 2;
                left.over |= giveWay.getAsBoolean();
                writeButTheRefused(campaignId, changes.subList(0, half), refusedBefore, left, giveWay);
                left.over |= giveWay.getAsBoolean();
                writeButTheRefused(campaignId, changes.subList(half, changes.size()), refusedBefore, left, giveWay);
                return;
            } else {
                Key key = Key.of(changes.getFirst());
                left.refused.add(key);
                if (!refusedBefore.contains(key)) {
                    left.why = Why.REFUSED;
                    // Said once for each thing: it is tried again every half minute
                    log.error("Writing the {} {} of campaign {} failed; it waits, the campaign's other changes are "
                            + "written", key.kind(), key.id(), campaignId, failure);
                }
            }
        }
        changes.forEach(change -> left.changes.put(Key.of(change), change));
    }

    /**
     * What the writer left out, as another campaign's row has the id: it waits as what the database refuses does. That
     * row may only wait to be deleted, as in memory the id was free.
     */
    private static void leaveTaken(List<Change> taken, Set<Key> refusedBefore, Left left) {
        for (Change change : taken) {
            Key key = Key.of(change);
            left.changes.put(key, change);
            left.refused.add(key);
            if (!refusedBefore.contains(key)) {
                left.why = Why.REFUSED;
                left.taken.add(key);
            }
        }
    }

    /** Says once for a save, and once for each thing, that another campaign has the ids of what was left out. */
    private static void sayTaken(UUID campaignId, Left left) {
        if (!left.taken.isEmpty()) {
            Key first = left.taken.getFirst();
            log.error("{} changes of campaign {} wait, as another campaign has a row with the id (the first is the {} "
                    + "{}); its other changes are written", left.taken.size(), campaignId, first.kind(), first.id());
        }
    }

    /**
     * Sends the logs' statements in the transaction under way. One whose values the database refuses is dropped:
     * unlike a thing's row, which a later change may put right, it would be refused for good (its fight is gone, say).
     * From one that fails otherwise on they are {@code left}, to be sent in their order, and all that are not sent
     * yet when {@code giveWay} says so (see {@link #writeButTheRefused}) or their time is up.
     */
    private void sendWhatCanBe(UUID campaignId, List<LaterWrite> statements, Left left, BooleanSupplier giveWay) {
        whileThereIsTime(statements, left, some -> sendButTheRefused(campaignId, some, left, giveWay));
        if (left.dropped > 0) {
            log.error("The database refuses {} lines of the logs of campaign {}; they are dropped, the campaign's "
                    + "other changes are written", left.dropped, campaignId, left.whyDropped);
        }
    }

    /** Sends the statements some at a time, for {@link #LOGS_TAKE_MS}; those after that are {@code left}. */
    private void whileThereIsTime(List<LaterWrite> statements, Left left, Consumer<List<LaterWrite>> send) {
        long until = clock.getAsLong() + LOGS_TAKE_MS;
        for (int from = 0; from < statements.size(); from += STATEMENTS_TOGETHER) {
            if (from > 0 && clock.getAsLong() >= until) {
                left.statements.addAll(statements.subList(from, statements.size()));
                return;
            }
            send.accept(statements.subList(from, Math.min(from + STATEMENTS_TOGETHER, statements.size())));
        }
    }

    private void sendButTheRefused(UUID campaignId, List<LaterWrite> statements, Left left,
                                   BooleanSupplier giveWay) {
        if (statements.isEmpty()) {
            return;
        }
        if (left.statements.isEmpty() && !left.over) {
            RuntimeException failure = whyNot(() -> writer.sendOrLeave(statements));
            if (failure == null) {
                return;
            }
            if (Why.of(failure) == Why.BUSY) {
                left.busy();
            } else if (statements.size() > 1) {
                int half = statements.size() / 2;
                left.over |= giveWay.getAsBoolean();
                sendButTheRefused(campaignId, statements.subList(0, half), left, giveWay);
                left.over |= giveWay.getAsBoolean();
                sendButTheRefused(campaignId, statements.subList(half, statements.size()), left, giveWay);
                return;
            } else if (DatabaseAway.refusesValues(failure)) {
                left.dropped++;
                left.whyDropped = left.whyDropped == null ? failure : left.whyDropped;
                return;
            } else {
                left.why = Why.REFUSED;
                log.error("Writing a line of the logs of campaign {} failed; it waits, with those after it",
                        campaignId, failure);
            }
        }
        left.statements.addAll(statements);
    }

    /** Why the work, which leaves the transaction as it was then, failed; null when it did not. Fails when away. */
    private static @Nullable RuntimeException whyNot(Runnable work) {
        try {
            work.run();
            return null;
        } catch (RuntimeException e) {
            if (DatabaseAway.is(e)) {
                throw e;
            }
            return e;
        }
    }

    /** The transaction that wrote what waited of the campaign has committed: only what it left out waits again. */
    void committed(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null || !w.writing.isHeldByCurrentThread()) {
            return;
        }
        boolean inFile;
        synchronized (w) {
            Left left = w.left;
            w.left = new Left();
            saveCommitted(campaignId, w);
            ended(campaignId, w, left);
            inFile = w.inFile;
        }
        w.writing.unlock();
        if (stopped && !inFile) {
            writeAllOf(campaignId, w, STOP_WAITS_MS); // what it left out: nobody else may come to write it
        }
    }

    /** A transaction that wrote all but what is {@code left} has committed. Called holding {@code w}. */
    private void ended(UUID campaignId, Waiting w, Left left) {
        if (w.tookAll && left.statements.isEmpty() && left.refused.containsAll(left.changes.keySet())) {
            w.savedUntil = w.takenAt;
        }
        if (left.isFine()) {
            if (w.why == Why.AWAY || w.why == Why.BUSY) {
                log.info("The changes of campaign {} that had to wait are written", campaignId);
            }
            w.waitAgain(Map.of(), left.statements);
            w.failures = 0;
            w.why = null;
            w.retryAt = 0;
            w.logsRetryAt = 0;
            w.refused.clear();
            countLogs(w);
            return;
        }
        w.refused.retainAll(left.changes.keySet());
        w.refused.addAll(left.refused);
        w.refused.removeAll(w.changes.keySet()); // changed since they were refused
        w.waitAgain(left.changes, left.statements);
        countLogs(w);
        // What was refused before and only waits on is no new failure: it is tried again when it was to be
        if (left.why != null) {
            w.failed(left.why, clock.getAsLong());
        }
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
            w.left = new Left();
            w.attemptEnded(false);
            w.waitAgain(w.now.changes(), w.now.statements());
        }
        w.writing.unlock();
        if (!store.isLoaded(campaignId)) {
            letGo(campaignId); // a campaign that was not made after all
        }
    }

    /** Forgets a campaign nothing waits of, whose turn the caller holds. */
    private void letGo(UUID campaignId) {
        waiting.computeIfPresent(campaignId, (_, w) -> {
            synchronized (w) {
                return w.isEmpty() && w.now.isEmpty() && !w.writing.isLocked() ? null : w;
            }
        });
    }

    /** Writes what waits of the campaign now, whatever the delay; false when it failed (it waits again then). */
    boolean writeNow(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        return w == null || writeAllOf(campaignId, w, Long.MAX_VALUE);
    }

    /**
     * Sends the statements of the campaign's logs that wait, in transactions of their own, for somebody about to read
     * the logs in the database; its rows, of which there may be many and some refused, are not written for it. The
     * reader may hold a connection already, so it waits {@link #READER_WAITS_MS} at most to get to it, few do so at a
     * time, and not again soon after it failed: then it is false, and the reader gets the logs without the latest
     * lines.
     */
    boolean sendLogs(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null) {
            return true;
        }
        synchronized (w) {
            if (w.hasLogs() && clock.getAsLong() < w.logsRetryAt) {
                return false;
            }
        }
        return sendLogs(campaignId, READER_WAITS_MS, true);
    }

    /** Whether statements of the campaign's logs wait to be sent, or are being sent. */
    boolean logsWait(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null) {
            return false;
        }
        synchronized (w) {
            return w.hasLogs();
        }
    }

    /**
     * {@link #sendLogs(UUID)}, for somebody about to change the logs in the database, which must have all of them for
     * it: what was sent later would be as if it had not been changed. False when they could not all be sent. The caller
     * holds no connection, so it needs none of the few places of the readers, which other campaigns' may have taken.
     */
    boolean sendAllLogs(UUID campaignId) {
        return sendLogs(campaignId, LOGS_CHANGE_WAITS_MS, false);
    }

    private boolean sendLogs(UUID campaignId, long waitMillis, boolean reader) {
        Waiting w = waiting.get(campaignId);
        if (w == null) {
            return true;
        }
        synchronized (w) {
            if (!w.hasLogs()) {
                return true;
            }
        }
        if (w.writing.isHeldByCurrentThread() || !lock(w, waitMillis)) {
            return false;
        }
        try {
            if (reader && !readers.tryAcquire(waitMillis, TimeUnit.MILLISECONDS)) {
                return false;
            }
            try {
                long until = clock.getAsLong() + waitMillis;
                boolean sent = true;
                boolean more = true;
                while (sent && more) {
                    sent = sendSomeLogs(campaignId, w);
                    synchronized (w) {
                        more = !w.statements.isEmpty();
                    }
                    if (more && (w.commits.get() > 0 || clock.getAsLong() >= until)) {
                        return false;
                    }
                }
                return sent;
            } finally {
                if (reader) {
                    readers.release();
                }
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        } finally {
            w.writing.unlock();
        }
    }

    /** Sends as many of the logs' statements as go at once, or in the time there is; false when that failed. */
    private boolean sendSomeLogs(UUID campaignId, Waiting w) {
        List<LaterWrite> statements;
        synchronized (w) {
            if (w.deleted || w.statements.isEmpty()) {
                return true;
            }
            statements = w.takeStatements();
            w.now = new Batch(Map.of(), statements, w.since, false);
        }
        List<LaterWrite> unsent;
        Left left = new Left();
        boolean sent = false;
        try {
            transaction().executeWithoutResult(_ -> {
                limitWaits();
                sendWhatCanBe(campaignId, statements, left, () -> w.commits.get() > 0);
                lastOfSave(campaignId, w, statements.size(), left);
            });
            synchronized (w) {
                saveCommitted(campaignId, w);
            }
            unsent = left.statements;
            sent = left.isFine();
        } catch (RuntimeException e) {
            unsent = statements;
            log.warn("The logs of campaign {} could not be sent by themselves; they wait ({})", campaignId,
                    e.toString());
        }
        synchronized (w) {
            w.attemptEnded(false); // nothing, when it committed
            w.waitAgain(Map.of(), unsent);
            countLogs(w);
            w.logsRetryAt = sent ? 0 : clock.getAsLong() + LOGS_RETRY_MS;
        }
        return sent;
    }

    /** Whether anything of the campaign waits to be written, or is being written. */
    public boolean hasUnwritten(UUID campaignId) {
        Waiting w = waiting.get(campaignId);
        if (w == null) {
            return false;
        }
        synchronized (w) {
            return !w.isEmpty() || !w.now.isEmpty();
        }
    }

    /** How many things wait to be written, of all campaigns. */
    public int unwritten() {
        int count = 0;
        for (Waiting w : waiting.values()) {
            synchronized (w) {
                count += w.changes.size() + w.statements.size() + w.now.size();
            }
        }
        return count;
    }

    /**
     * The campaigns with something that has waited to be written for {@code atLeast} or longer, and since when each
     * has: what was done in it since would be lost if the server stopped without a word. What the database refuses by
     * itself does not count, as it would be for good.
     */
    public @NonNull Map<UUID, Instant> unsavedFor(Duration atLeast) {
        long until = clock.getAsLong() - atLeast.toMillis();
        Map<UUID, Instant> unsaved = new HashMap<>();
        waiting.forEach((campaignId, w) -> {
            synchronized (w) {
                long since = w.unsavedSince();
                if (since <= until) {
                    unsaved.put(campaignId, Instant.ofEpochMilli(since));
                }
            }
        });
        return unsaved;
    }

    /** The database can be reached again: what waited for it is written now, not when it was to be tried next. */
    void databaseIsBack() {
        for (Waiting w : waiting.values()) {
            synchronized (w) {
                if (w.why == Why.AWAY) {
                    w.retryAt = 0;
                }
                w.logsRetryAt = 0;
            }
        }
        wake();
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

    /**
     * Writes what waits of the campaign, however many transactions its logs take; false when some of it could not be,
     * or a commit waits to go first (it takes some of what is left with it).
     */
    private boolean writeAllOf(UUID campaignId, Waiting w, long waitMillis) {
        while (write(campaignId, w, waitMillis)) {
            synchronized (w) {
                if (w.isEmpty()) {
                    return true;
                }
            }
            if (w.commits.get() > 0) {
                return false;
            }
        }
        return false;
    }

    /**
     * Writes what waits of the campaign, in one transaction: all its changes, and as many of its logs' statements as
     * go at once. The rest waits for its next turn, after the other campaigns'. False when some of what was taken
     * could not be written, or somebody else writes the campaign for longer.
     */
    private boolean write(UUID campaignId, Waiting w, long waitMillis) {
        return write(campaignId, w, waitMillis, true);
    }

    /** {@link #write(UUID, Waiting, long)}, or its changes only, without {@code logs}. */
    private boolean write(UUID campaignId, Waiting w, long waitMillis, boolean logs) {
        if (!lock(w, waitMillis)) {
            return false;
        }
        try {
            Batch batch;
            Set<Key> refused;
            boolean isolate;
            synchronized (w) {
                if (w.deleted || w.changes.isEmpty() && (!logs || w.statements.isEmpty())) {
                    return true;
                }
                batch = w.take(logs, clock.getAsLong());
                refused = new LinkedHashSet<>(w.refused);
                isolate = !refused.isEmpty() || w.failures >= ISOLATE_AFTER && w.why == Why.REFUSED;
            }
            return write(campaignId, w, batch, refused, isolate);
        } finally {
            w.writing.unlock();
        }
    }

    /** Writes what was taken, in one transaction; false when some of it was not. */
    private boolean write(UUID campaignId, Waiting w, Batch batch, Set<Key> refused, boolean isolate) {
        Left left = new Left();
        try {
            transaction().executeWithoutResult(_ -> {
                limitWaits();
                if (isolate) {
                    writeWhatCanBe(campaignId, w, batch, refused, left);
                } else {
                    writeTogether(campaignId, batch, left);
                }
                sayTaken(campaignId, left);
                lastOfSave(campaignId, w, batch.statements().size(), left);
            });
        } catch (RuntimeException e) {
            notWritten(campaignId, w, batch, e);
            return false;
        }
        synchronized (w) {
            saveCommitted(campaignId, w);
            ended(campaignId, w, left);
            if (!left.refused.isEmpty() && left.why == null) {
                w.failed(Why.REFUSED, clock.getAsLong()); // tried again, in vain
            }
        }
        return left.isFine();
    }

    /** From here on the writer's transaction waits only so long for a lock, or for an answer. */
    private void limitWaits() {
        // First of all, so that nothing is sent without it. At the stop no longer than there is time, so that what is
        // not written can still be saved.
        writer.waitForAnswers(stopped ? (int) stopHas(ANSWER_WAITS_MS)
                : ANSWER_WAITS_MS);
        writer.waitBrieflyForLocks();
    }

    /** The logs' statements first, as in a commit that writes at once. */
    private void writeTogether(UUID campaignId, Batch batch, Left left) {
        whileThereIsTime(batch.statements(), left, writer::send);
        if (!batch.changes().isEmpty()) {
            leaveTaken(writer.write(campaignId, batch.changes().values(), false), Set.of(), left);
        }
    }

    /** What was refused before is tried last, when all else is written; not at all when somebody waits by then. */
    private void writeWhatCanBe(UUID campaignId, Waiting w, Batch batch, Set<Key> refused, Left left) {
        BooleanSupplier giveWay = () -> w.commits.get() > 0;
        sendWhatCanBe(campaignId, batch.statements(), left, giveWay);
        Map<Key, Change> rest = new LinkedHashMap<>(batch.changes());
        Map<Key, Change> again = new LinkedHashMap<>();
        for (Key key : refused) {
            Change change = rest.remove(key);
            if (change != null) {
                again.put(key, change);
            }
        }
        writeButTheRefused(campaignId, inWriteOrder(rest), refused, left, giveWay);
        left.over |= giveWay.getAsBoolean();
        writeButTheRefused(campaignId, inWriteOrder(again), refused, left, giveWay);
    }

    /** The writer's transaction failed as a whole. */
    private void notWritten(UUID campaignId, Waiting w, Batch batch, RuntimeException e) {
        Why why = Why.of(e);
        synchronized (w) {
            Why before = w.why;
            w.attemptEnded(false);
            w.waitAgain(batch.changes(), batch.statements());
            if (w.deleted) {
                return;
            }
            w.failed(why, clock.getAsLong());
            if (why == Why.REFUSED) {
                log.warn("Writing {} changes of campaign {} failed ({} times in a row); tried again later",
                        batch.size(), campaignId, w.failures, e);
            } else if (why != before) {
                // Once per time it is, and without the trace: every campaign in play says the same.
                log.warn("The database cannot be reached, or is busy: the changes of campaign {} wait, and are "
                        + "tried again until they are written ({})", campaignId, e.toString());
            }
        }
    }

    /** The changes in the order {@link RowWriter} writes them: deletions the kinds' order back, then the rest. */
    private static List<Change> inWriteOrder(Map<Key, Change> changes) {
        List<Change> deleted = new ArrayList<>();
        List<Change> saved = new ArrayList<>();
        for (Change change : changes.values()) {
            (change.now() == null ? deleted : saved).add(change);
        }
        Comparator<Change> byKind = Comparator.comparingInt(change -> Kinds.ALL.indexOf(change.kind()));
        deleted.sort(byKind.reversed());
        saved.sort(byKind);
        List<Change> all = new ArrayList<>(deleted);
        all.addAll(saved);
        return all;
    }

    /**
     * A campaign that is to be written: {@code first} are those whose changes have waited long enough, or hurry, then
     * come those with logs only, or whose logs would pile up; and in both those that take the least. Those that have
     * waited for twice the delay since their latest turn are late, the longest first ({@code lateSince}), and take
     * turns with the others (see {@link #tick}): however many that take less there are, everybody gets a turn. None is
     * late at the stop, where as many as can be are to be written.
     */
    private record Turn(UUID campaignId, Waiting w, long lateSince, boolean first, long cost) {

        /** The {@link #lateSince} of one that is not late. */
        private static final long NOT_LATE = Long.MAX_VALUE;

        boolean isLate() {
            return lateSince != NOT_LATE;
        }

        private static final Comparator<Turn> ORDER = Comparator.comparingLong(Turn::lateSince)
                .thenComparing(Comparator.comparing(Turn::first).reversed())
                .thenComparingLong(Turn::cost);
    }

    /** The campaigns that are to be written, in the order of their turns; {@code which} is asked holding each. */
    private List<Turn> turns(BiPredicate<Long, Waiting> which) {
        long now = clock.getAsLong();
        long delay = properties.flushDelay().toMillis();
        List<Turn> turns = new ArrayList<>();
        waiting.forEach((campaignId, w) -> {
            synchronized (w) {
                if (which.test(now, w)) {
                    long waitsSince = Math.max(w.since, w.turnAt);
                    boolean late = !stopped && now - waitsSince >= 2 * delay;
                    turns.add(new Turn(campaignId, w, late ? waitsSince : Turn.NOT_LATE,
                            w.soon || !w.changes.isEmpty() && now - w.since >= delay, w.cost()));
                }
            }
        });
        turns.sort(Turn.ORDER);
        return turns;
    }

    /**
     * Writes the campaigns whose oldest change waited long enough, or whose logs would pile up, for {@link #ROUND_MS}
     * or a little longer: then it is looked anew whose turn is next, as others may be due by then. Forgets idle ones
     * now and then.
     *
     * <p>The late ones go first, but after each the others get as much time as it took ({@link #owed}): however many
     * late ones there are, those that take little do not wait for all of them.
     */
    void tick() {
        long delay = properties.flushDelay().toMillis();
        long from = clock.getAsLong();
        Map<Boolean, List<Turn>> due = turns((now, w) -> w.isDue(now, delay, allLogsPileUp())
                || w.onlyLogsAreDue(now, allLogsPileUp())).stream().collect(Collectors.partitioningBy(Turn::isLate));
        Deque<Turn> late = new ArrayDeque<>(due.get(true));
        Deque<Turn> others = new ArrayDeque<>(due.get(false));
        while (!late.isEmpty() || !others.isEmpty()) {
            long began = clock.getAsLong();
            if (began - from >= ROUND_MS) {
                wake();
                break;
            }
            boolean aLateOne = others.isEmpty() || !late.isEmpty() && owed <= 0;
            Turn turn = aLateOne ? late.remove() : others.remove();
            takeTurn(turn.campaignId(), turn.w(), delay);
            long took = Math.max(1, clock.getAsLong() - began);
            owed = aLateOne ? took : Math.max(0, owed - took);
        }
        long now = clock.getAsLong();
        if (now - forgotAt >= FORGET_EVERY_MS) {
            forgotAt = now;
            forgetIdle();
        }
    }

    private void takeTurn(UUID campaignId, Waiting w, long delay) {
        long from = clock.getAsLong();
        boolean due;
        boolean onlyLogs;
        boolean all = allLogsPileUp();
        synchronized (w) {
            due = w.isDue(from, delay, all);
            onlyLogs = w.onlyLogsAreDue(from, all);
        }
        // Not while a commit writes the campaign's changes itself (see writeInCommit): it may take its time, and the
        // other campaigns' are due too. The next tick looks again.
        if (!due && !onlyLogs || !lock(w, 0)) {
            return;
        }
        try {
            if (due) {
                write(campaignId, w, 0);
            } else {
                sendSomeLogs(campaignId, w);
            }
        } finally {
            w.writing.unlock();
        }
        synchronized (w) {
            w.turnAt = clock.getAsLong();
            w.took = Math.max(w.turnAt - from, w.took / 2);
        }
    }

    /** Forgets the campaigns nobody used for a while that have nothing unwritten; they are read again when needed. */
    void forgetIdle() {
        long idle = properties.campaignIdle().toMillis();
        Set<UUID> known = new LinkedHashSet<>(store.loaded());
        known.addAll(waiting.keySet());
        for (UUID campaignId : known) {
            if (hasUnwritten(campaignId) || !order.tryLock(campaignId)) {
                continue;
            }
            try {
                if (!hasUnwritten(campaignId) && (store.forget(campaignId, idle) || !store.isLoaded(campaignId))) {
                    letGo(campaignId);
                }
            } finally {
                order.unlock(campaignId);
            }
        }
    }

    /**
     * Writes everything that waits, trying again for a while; true when nothing is left. No longer than that, however
     * many campaigns wait: while the database cannot be reached each takes as long as the wait for a connection, so the
     * others are not tried until it is asked again, beginning with the one after. All campaigns' changes are written
     * before anybody's logs, beginning with the campaigns that take the least. It ends sooner when all that is left has
     * been refused by itself, but not while a commit is under way: what that has to leave out waits here only once it
     * has ended. Should it outlast the time there is, what it is known to leave out counts as left.
     */
    boolean writeAll(long triesMillis) {
        long until = clock.getAsLong() + triesMillis;
        List<UUID> campaigns = new ArrayList<>();
        boolean logs = false;
        while (true) {
            // Asked before what waits is looked for: then what a commit that has ended by now left out is found
            boolean underWay = isCommitUnderWay();
            Set<UUID> known = new HashSet<>(campaigns);
            turns((_, w) -> !w.isEmpty()).stream().map(Turn::campaignId).filter(id -> !known.contains(id))
                    .forEach(campaigns::add);
            if (database.isAway() && until - clock.getAsLong() >= PING_TAKES_MS) {
                database.ping(); // else what is tried is refused until it is asked next, which may be too late
            }
            boolean all = true;
            boolean mayHelp = false;
            boolean more = false;
            for (int i = 0; i < campaigns.size() && clock.getAsLong() < until; i++) {
                Waiting w = waiting.get(campaigns.get(i));
                if (w == null || write(campaigns.get(i), w,
                        Math.clamp(until - clock.getAsLong(), 0, STOP_WAITS_MS), logs)) {
                    more |= w != null && hasUnwritten(campaigns.get(i));
                    continue;
                }
                Why why;
                synchronized (w) {
                    why = w.why;
                    mayHelp |= why != Why.REFUSED || w.refused.isEmpty();
                }
                if (why == Why.AWAY) {
                    Collections.rotate(campaigns, -(i + 1));
                    all = false;
                    break;
                }
            }
            underWay |= isCommitUnderWay(); // one may have begun, or waited for its turn, meanwhile
            mayHelp |= underWay;
            boolean over = clock.getAsLong() >= until;
            if (unwritten() == 0 && (!underWay || over && !isMoreLeftOut())) {
                return true;
            }
            if (all && !logs) {
                logs = true;
                more = true;
            }
            if (!mayHelp && !more || over) {
                return false;
            }
            if (more) {
                continue;
            }
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return unwritten() == 0 && !isMoreLeftOut();
            }
        }
    }

    /** Whether a save that is under way, and may commit any moment, has left something out. */
    private boolean isMoreLeftOut() {
        return waiting.values().stream().anyMatch(w -> {
            synchronized (w) {
                return w.attempt != null && !w.attempt.left().isEmpty();
            }
        });
    }

    /** Whether a commit writes a campaign's changes, or waits to; the caller writes none just then. */
    private boolean isCommitUnderWay() {
        return waiting.values().stream().anyMatch(w -> w.commits.get() > 0 || w.writing.isLocked());
    }

    @Override
    public void start() {
        start(Executors.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("play-state-writer").daemon()
                .factory()));
    }

    /** {@link #start()}, writing on the {@code thread}. */
    void start(ScheduledExecutorService thread) {
        stopped = false;
        long tick = Math.clamp(properties.flushDelay().toMillis() / 5, 100, 1_000);
        executor = thread;
        saves.putAll(writer.saves());
        schema = writer.schemaVersion();
        database.whenBack(this::databaseIsBack);
        executor.scheduleWithFixedDelay(this::tickOrLog, tick, tick, TimeUnit.MILLISECONDS);
        running = true;
    }

    @Override
    public void stop() {
        running = false;
        stopUntil = clock.getAsLong() + STOP_TRIES_MS;
        stopped = true;
        if (executor != null) {
            executor.shutdown();
            try {
                executor.awaitTermination(5, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        if (!writeAll(stopUntil - clock.getAsLong())) {
            saveUnwritten();
        }
    }

    /**
     * Saves what could not be written as JSON, to be put back at the next start, and says where. While a save of a
     * campaign is still under way nobody knows how it ends, so the campaign is there twice: with all that waits should
     * the save not commit, and with what it left out should it. The next start finds which it was.
     */
    private void saveUnwritten() {
        List<OfCampaign> campaigns = new ArrayList<>();
        AtomicInteger count = new AtomicInteger();
        waiting.forEach((campaignId, w) -> {
            synchronized (w) {
                w.inFile = true;
                OfCampaign without = unwritten(campaignId, saves.get(campaignId), w.maybe, w.now.changes(),
                        w.now.statements(), w);
                OfCampaign with = w.attempt == null ? null : unwritten(campaignId, w.attempt.id(), List.of(),
                        w.attempt.left().changes, w.attempt.left().statements, w);
                int most = Math.max(without.size(), with == null ? 0 : with.size());
                if (most == 0) {
                    return;
                }
                count.addAndGet(most);
                // One of the two may be empty: it is how the next start knows that nothing is missing
                if (without.size() > 0 || without.goesOnFromASave()) {
                    campaigns.add(without);
                }
                if (with != null) {
                    campaigns.add(with);
                }
            }
        });
        if (campaigns.isEmpty()) {
            return; // what was left was written meanwhile
        }
        Unwritten unwritten = new Unwritten(schema, campaigns);
        Path file = UnwrittenFiles.in(properties.unwrittenDir(), Instant.now());
        try {
            // First without the logs, which may be far more: running out of memory for them ends the server at once
            UnwrittenFiles.save(file, unwritten.withoutLogs().toJson());
            log.error("{} changes could not be written when the server stopped: those of the play state are saved in "
                    + "{}, to be put back at the next start", count, file);
        } catch (IOException | RuntimeException e) {
            log.error("{} changes of the play state could not be written when the server stopped, nor saved in {}",
                    count, file, e);
            return;
        }
        if (unwritten.hasLogs()) {
            saveLogsToo(unwritten, file,
                    Math.min(MOST_LOGS_IN_FILE, Runtime.getRuntime().maxMemory() / LOGS_PART_OF_MEMORY));
        }
    }

    /** Puts the same with the logs in the place of the file, as far as they have room in {@code most} characters. */
    private static void saveLogsToo(Unwritten unwritten, Path file, long most) {
        Unwritten within = unwritten.withLogsWithin(most);
        long without = IntStream.range(0, within.campaigns().size()).filter(i -> within.campaigns().get(i)
                .statements().size() < unwritten.campaigns().get(i).statements().size()).count();
        try {
            if (within.hasLogs()) {
                UnwrittenFiles.putInPlaceOf(file, within.toJson());
            }
            if (without > 0) {
                log.error("The dice and fight logs of {} campaigns are not saved in {}, as they are too large", without,
                        file);
            }
        } catch (IOException | RuntimeException e) {
            log.error("The dice and fight logs that were not written could not be saved in {}: only the play state is",
                    file, e);
        }
    }

    /** These of a campaign, then what came after them, which go on from one of the saves. Called holding {@code w}. */
    private static OfCampaign unwritten(UUID campaignId, @Nullable UUID saved, Collection<Attempt> maybe,
                                        Map<Key, Change> first, List<LaterWrite> firstStatements, Waiting w) {
        Map<Key, Change> changes = new LinkedHashMap<>(first);
        w.changes.forEach((key, change) -> changes.merge(key, change, Change::then));
        List<LaterWrite> statements = new ArrayList<>(firstStatements);
        statements.addAll(w.statements);
        return new OfCampaign(campaignId, saved, List.copyOf(maybe), UUID.randomUUID(),
                List.copyOf(changes.values()), statements);
    }

    /** What became of what was to be put back of a campaign, and those of its changes the database refuses. */
    record PutBack(Outcome outcome, List<Change> refused) {

        enum Outcome {
            /** It is put back. */
            DONE,
            /** It was before, and only its file is left. */
            BEFORE,
            /** It was before, but for some of it that the database refused, and which the file still has. */
            BEFORE_BUT_THE_REFUSED,
            /** The database has another state of the campaign than the one it goes on from, or no such campaign. */
            OTHER_STATE
        }
    }

    /**
     * Writes what could not be written of a campaign when the server stopped, in one transaction, when the database has
     * the campaign as it was then. Before the start, while nobody plays: nothing of the campaign is in memory. Fails
     * when the database cannot be reached, or somebody holds one of the rows.
     */
    PutBack putBack(OfCampaign of) {
        return transaction().execute(_ -> {
            limitWaits();
            UUID has = writer.saveOf(of.campaign());
            if (of.next().equals(has)) {
                return new PutBack(PutBack.Outcome.BEFORE, List.of());
            } else if (of.nextButTheRefused().equals(has)) {
                return new PutBack(PutBack.Outcome.BEFORE_BUT_THE_REFUSED, List.of());
            }
            Attempt last = has == null ? null : has.equals(of.saved()) ? new Attempt(has, 0, Set.of())
                    : of.maybe().stream().filter(attempt -> attempt.save().equals(has)).findFirst().orElse(null);
            if (last == null) {
                return new PutBack(PutBack.Outcome.OTHER_STATE, List.of());
            }
            List<LaterWrite> statements = of.statements().subList(Math.min(last.statements(), of.statements().size()),
                    of.statements().size());
            while (!statements.isEmpty()) {
                statements = sendAgain(of.campaign(), statements);
            }
            Map<Key, Change> changes = new LinkedHashMap<>();
            of.changes().forEach(change -> changes.put(Key.of(change), change));
            changes.keySet().removeAll(last.newer());
            Left left = new Left();
            writeButTheRefused(of.campaign(), inWriteOrder(changes), Set.of(), left, () -> false);
            sayTaken(of.campaign(), left);
            if (left.over) {
                throw new CannotAcquireLockException("Somebody holds a row of campaign " + of.campaign());
            }
            writer.saved(of.campaign(), left.changes.isEmpty() ? of.next() : of.nextButTheRefused());
            return new PutBack(PutBack.Outcome.DONE, List.copyOf(left.changes.values()));
        });
    }

    /** Sends as many of the statements as there is time for at once; those that are left. */
    private List<LaterWrite> sendAgain(UUID campaignId, List<LaterWrite> statements) {
        Left left = new Left();
        sendWhatCanBe(campaignId, statements, left, () -> false);
        if (left.over) {
            throw new CannotAcquireLockException("Somebody holds a row of the logs of campaign " + campaignId);
        } else if (left.why != null) {
            throw new IllegalStateException("The logs of campaign " + campaignId + " cannot be written");
        }
        return left.statements;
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
