package se.eris.rrpg.remoterpg.security;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.SmartLifecycle;
import org.springframework.jdbc.core.JdbcOperations;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.store.StoreProperties;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;

/**
 * The HTTP sessions kept in memory, for {@link KeptSessionRepository}: those with a campaign login or a sign-in, as
 * read from the database, so that a request of a browser in play reads and writes no session. What a session holds
 * is always in the database first: one kept is let go by everything that writes its row or its attributes
 * ({@link #changed}), and read again by the next request. Only when a session was last used is known here first; it
 * is written every {@code rrpg.store.flush-delay} ({@link #flush}; at once when that is zero), and when the server
 * stops. A crash so loses at most that much of it, and sessions run out that much earlier, never later.
 *
 * <p>At most {@code rrpg.sessions.kept} are kept (20 000 unless set); the others are read and written as before any
 * were kept, as all are with {@code rrpg.sessions.in-memory} set to false. Only one server runs against a database
 * (see CLAUDE.md), and nothing else changes the sessions' rows while it runs. A session whose row was deleted there
 * all the same (by hand, or as run out) is let go by the first flush after it was used; until then its browser is
 * let in.
 */
@Slf4j
@Component
public class KeptSessions implements SmartLifecycle {

    /** Raises when a session was last used and with it when it runs out, never lowering either; no row: it is gone. */
    static final String TOUCH = "UPDATE SPRING_SESSION SET LAST_ACCESS_TIME = GREATEST(LAST_ACCESS_TIME, ?),"
            + " EXPIRY_TIME = GREATEST(EXPIRY_TIME, ?) WHERE SESSION_ID = ?";
    /**
     * How long a session is not kept after a write of it that failed: the database may have made it all the same, a
     * little later, when the connection was lost as it was committed, say.
     */
    static final Duration UNSURE = Duration.ofSeconds(60);
    private static final int STRIPES = 256;

    /**
     * A session as the database holds it, its attributes as the JSON they are stored as (each request reads its own
     * objects from it, so none is shared), and when it was last used, which requests move on.
     */
    static final class Entry {

        private final String id;
        private final Instant created;
        private final Duration maxInactive;
        private final Map<String, byte[]> attributes;
        private final AtomicLong lastAccessed;
        /** When it was last used as the database has it. */
        private volatile long written;

        Entry(String id, Instant created, Instant lastAccessed, Duration maxInactive, Map<String, byte[]> attributes) {
            this.id = id;
            this.created = created;
            this.maxInactive = maxInactive;
            this.attributes = Map.copyOf(attributes);
            this.lastAccessed = new AtomicLong(lastAccessed.toEpochMilli());
            this.written = lastAccessed.toEpochMilli();
        }

        String id() {
            return id;
        }

        Instant created() {
            return created;
        }

        Duration maxInactive() {
            return maxInactive;
        }

        /** The attributes as stored; neither the map nor the bytes are to be changed. */
        Map<String, byte[]> attributes() {
            return attributes;
        }

        Instant lastAccessed() {
            return Instant.ofEpochMilli(lastAccessed.get());
        }

        /** Whether it has run out, as Spring Session judges one: unused for as long as it is kept. */
        boolean expired(Instant now) {
            return !maxInactive.isNegative() && now.minus(maxInactive).compareTo(lastAccessed()) >= 0;
        }

        /** When it runs out, used last then; such a session is kept for some time (see {@link #keep}). */
        private long expiry(long lastAccessedMillis) {
            return lastAccessedMillis + maxInactive.toMillis();
        }
    }

    private final JdbcOperations jdbc;
    private final TransactionOperations own;
    private final boolean enabled;
    private final int most;
    private final Duration flushDelay;
    private final Clock clock;
    private final ConcurrentMap<String, Entry> entries = new ConcurrentHashMap<>();
    /** One for the sessions of each stripe, held by who writes one of them to the database, while it does. */
    private final ReentrantLock[] locks = new ReentrantLock[STRIPES];
    /** How many times something of the sessions of each stripe was written; read and changed under its guard. */
    private final long[] stamps = new long[STRIPES];
    /** Until when the sessions of each stripe are not kept, in milliseconds (see {@link #UNSURE}); as the stamps. */
    private final long[] unsureUntil = new long[STRIPES];
    /** What a stripe's stamp and entries change under: held for a moment, never while the database is asked. */
    private final Object[] guards = new Object[STRIPES];
    private volatile boolean running;
    private volatile boolean away;
    private @Nullable ScheduledExecutorService executor;

    @Autowired
    KeptSessions(JdbcOperations jdbc, PlatformTransactionManager transactions, StoreProperties store,
                 @Value("${rrpg.sessions.in-memory:true}") boolean enabled,
                 @Value("${rrpg.sessions.kept:20000}") int most) {
        this(jdbc, ownTransactions(transactions), enabled, most, store.flushDelay(), Clock.systemUTC());
    }

    KeptSessions(JdbcOperations jdbc, TransactionOperations own, boolean enabled, int most, Duration flushDelay,
                 Clock clock) {
        this.jdbc = jdbc;
        this.own = own;
        this.enabled = enabled;
        this.most = most;
        this.flushDelay = flushDelay;
        this.clock = clock;
        for (int i = 0; i < STRIPES; i++) {
            locks[i] = new ReentrantLock();
            guards[i] = new Object();
        }
    }

    /** A transaction of its own each time, as Spring Session's: the pool's connections do not commit by themselves. */
    private static TransactionOperations ownTransactions(PlatformTransactionManager transactions) {
        TransactionTemplate own = new TransactionTemplate(transactions);
        own.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return own;
    }

    /** Whether sessions are kept at all ({@code rrpg.sessions.in-memory}). */
    public boolean enabled() {
        return enabled;
    }

    Instant now() {
        return clock.instant();
    }

    private static int stripe(String id) {
        return (id.hashCode() & 0x7fffffff) % STRIPES;
    }

    /**
     * The lock that whoever writes a session to the database holds meanwhile, by the id the session had when it was
     * read: those who write the same session do so one after the other, each to the session as the one before left
     * it.
     */
    ReentrantLock lock(String id) {
        return locks[stripe(id)];
    }

    /** The session as kept; null when it is not, or has run out (it is let go then, and the database decides). */
    @Nullable Entry kept(String id) {
        Entry entry = entries.get(id);
        if (entry != null && entry.expired(now())) {
            entries.remove(id, entry);
            return null;
        }
        return entry;
    }

    /** What {@link #keep} is given, taken before the session is read from the database. */
    long stamp(String id) {
        synchronized (guards[stripe(id)]) {
            return stamps[stripe(id)];
        }
    }

    /**
     * Keeps a session read from the database since {@code stamp} was taken, unless something was written of it (or of
     * another on its stripe) meanwhile, a write of it failed a short while ago, enough are kept already, or it never
     * runs out (none of the app's is so): null then, and it is read again the next time.
     */
    @Nullable Entry keep(String id, long stamp, Supplier<Entry> read) {
        synchronized (guards[stripe(id)]) {
            if (!enabled || stamps[stripe(id)] != stamp || entries.size() >= most
                    || clock.millis() < unsureUntil[stripe(id)]) {
                return null;
            }
            Entry entry = read.get();
            if (entry.maxInactive().isNegative()) {
                return null;
            }
            entries.put(id, entry);
            return entry;
        }
    }

    /**
     * Something of the session with the id is being written to the database, or was: it is no longer kept, and one
     * being read meanwhile will not be. Called before the write and after it, however it went.
     */
    void changed(String id) {
        synchronized (guards[stripe(id)]) {
            stamps[stripe(id)]++;
            entries.remove(id);
        }
    }

    /**
     * A write of the session failed, so what the database holds of it is not known for sure: neither it nor the others
     * on its stripe are kept for a while ({@link #UNSURE}), and each request reads them there.
     */
    void unsure(String id) {
        synchronized (guards[stripe(id)]) {
            unsureUntil[stripe(id)] = clock.millis() + UNSURE.toMillis();
        }
    }

    /**
     * A request of the session ended that changed nothing of it: it was used then. Written with the next flush; at
     * once when nothing waits ({@code rrpg.store.flush-delay} zero), and when the session, as the database has it,
     * runs out before that flush and Spring Session's cleanup could take its row (the request is answered all the
     * same when that write fails: the flush tries again).
     */
    void used(Entry entry, Instant at) {
        entry.lastAccessed.accumulateAndGet(at.toEpochMilli(), Math::max);
        if (flushDelay.isZero()) {
            write(List.of(entry));
        } else if (entry.expiry(entry.written) - at.toEpochMilli() < 2 * flushDelay.toMillis()) {
            try {
                write(List.of(entry));
            } catch (RuntimeException e) {
                log.debug("When a session about to run out was used could not be written at once", e);
            }
        }
    }

    /**
     * Writes that a request of the session that changes it used it then, if the database does not have it: before the
     * session is read there again, which would otherwise find it unused for longer than it was.
     */
    void write(Entry entry, Instant at) {
        entry.lastAccessed.accumulateAndGet(at.toEpochMilli(), Math::max);
        write(List.of(entry));
    }

    /**
     * Writes when each kept session was last used, where the database does not have it; one whose row is gone is let
     * go, as is one that has run out.
     */
    void flush() {
        Instant now = now();
        entries.values().removeIf(entry -> entry.expired(now));
        write(new ArrayList<>(entries.values()));
    }

    private void write(List<Entry> all) {
        List<Entry> unwritten = new ArrayList<>();
        List<Object[]> rows = new ArrayList<>();
        for (Entry entry : all) {
            long last = entry.lastAccessed.get();
            if (last > entry.written) {
                unwritten.add(entry);
                rows.add(new Object[]{last, entry.expiry(last), entry.id});
            }
        }
        if (rows.isEmpty()) {
            return;
        }
        int[] written = own.execute(_ -> jdbc.batchUpdate(TOUCH, rows));
        for (int i = 0; i < unwritten.size(); i++) {
            Entry entry = unwritten.get(i);
            if (written != null && i < written.length && written[i] == 0) {
                // Its row is gone: it ran out as the database had it, or was deleted there
                entries.remove(entry.id, entry);
            } else {
                long last = (Long) rows.get(i)[0];
                entry.written = Math.max(entry.written, last);
            }
        }
    }

    /** How many sessions are kept, for tests. */
    int size() {
        return entries.size();
    }

    private void tick() {
        try {
            flush();
            if (away) {
                away = false;
                log.info("The database can be reached again: when the sessions were last used is written");
            }
        } catch (RuntimeException e) {
            if (!away) {
                away = true;
                log.warn("When the sessions were last used could not be written, and is tried again: {}",
                        e.getMessage());
            }
        }
    }

    @Override
    public void start() {
        running = true;
        if (!enabled || flushDelay.isZero()) {
            return;
        }
        executor = Executors.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("session-writer").daemon()
                .factory());
        long millis = flushDelay.toMillis();
        executor.scheduleWithFixedDelay(this::tick, millis, millis, TimeUnit.MILLISECONDS);
    }

    @Override
    public void stop() {
        running = false;
        if (executor != null) {
            executor.shutdown();
            try {
                if (!executor.awaitTermination(10, TimeUnit.SECONDS)) {
                    executor.shutdownNow();
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            executor = null;
        }
        try {
            flush();
        } catch (RuntimeException e) {
            log.warn("When the sessions were last used could not be written as the server stopped: {}",
                    e.getMessage());
        }
    }

    @Override
    public boolean isRunning() {
        return running;
    }

    /**
     * Stops after the web server, once the requests under way finished, and after the play state is written or saved
     * (lower phases stop later): when sessions were last used is not to take of the time that has. Before the
     * database's connections close.
     */
    @Override
    public int getPhase() {
        return WebServerApplicationContext.START_STOP_LIFECYCLE_PHASE - 2048;
    }
}
