package se.eris.rrpg.remoterpg.store;

import com.zaxxer.hikari.HikariDataSource;
import com.zaxxer.hikari.HikariPoolMXBean;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.datasource.DelegatingDataSource;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Knows when the database cannot be reached. The first who waits in vain for a connection finds out; from then on it
 * is asked every {@link #PING_EVERY} whether it is back, and until it is, whoever needs a connection is refused at once
 * rather than after the pool's wait, which a change to a campaign spends holding the campaign's turn: play, which needs
 * no connection, would wait behind it. Once it answers, those who asked to be told are ({@link #whenBack}).
 *
 * <p>A pool whose connections are all in use refuses one after the same wait. That is no outage: the others get theirs
 * in turn, so then nobody is refused for it. As one that is handed on counts as free for a moment, it is looked at
 * before the wait and after it, and a ping that finds all in use ends an outage that was none.
 */
@Slf4j
public class DatabaseWatch implements AutoCloseable {

    /** How often a database that is away is asked whether it is back. */
    static final Duration PING_EVERY = Duration.ofSeconds(5);
    /** How long a connection it gives has to answer, in seconds. */
    private static final int ANSWERS_IN_S = 1;
    /** How often it is logged at most that all connections were in use. */
    private static final long SAY_USED_UP_EVERY_NS = Duration.ofMinutes(1).toNanos();

    private final Duration pingEvery;
    private final List<Runnable> whenBack = new CopyOnWriteArrayList<>();
    private volatile @Nullable DataSource pool;
    private volatile boolean away;
    /** The thread that asks whether the database is back; null while it is not away. */
    private @Nullable Thread pinging;
    private boolean closed;
    /** When it was logged last that all connections were in use; null when it never was. */
    private @Nullable Long saidUsedUp;

    public DatabaseWatch() {
        this(PING_EVERY);
    }

    DatabaseWatch(Duration pingEvery) {
        this.pingEvery = pingEvery;
    }

    /** The pool, refusing at once while the database is known to be away. */
    public @NonNull DataSource watched(DataSource pool) {
        this.pool = pool;
        return new Watched(pool);
    }

    /** Has this done each time the database is back, on the thread that found out. */
    public void whenBack(Runnable work) {
        whenBack.add(work);
    }

    /** Whether the database could not be reached, and has not been since. */
    public boolean isAway() {
        return away;
    }

    /**
     * Asks the database now whether it is there, rather than when it is to be asked next. Whether it answered, or all
     * connections are in use, so that it is not away.
     */
    public boolean ping() {
        DataSource asked = pool;
        if (asked == null) {
            return !away;
        }
        try (Connection connection = asked.getConnection()) {
            if (!connection.isValid(ANSWERS_IN_S)) {
                return false;
            }
        } catch (SQLException | RuntimeException e) { // whatever fails, it is asked again
            log.debug("The database did not answer", e);
            if (!isUsedUp(asked)) {
                return false;
            }
        }
        back();
        return true;
    }

    private synchronized void lost(SQLException why) {
        if (away || closed) {
            return;
        }
        away = true;
        log.warn("The database cannot be reached: what needs it is refused, and it is asked every {} s whether it is "
                + "back ({})", pingEvery.toSeconds(), why.toString());
        pinging = Thread.ofVirtual().name("database-ping").start(this::pingUntilBack);
    }

    private synchronized void usedUp(SQLException why) {
        long now = System.nanoTime();
        if (saidUsedUp == null || now - saidUsedUp >= SAY_USED_UP_EVERY_NS) {
            saidUsedUp = now;
            log.warn("A connection to the database was waited for in vain, as all were in use ({})", why.toString());
        }
    }

    private void back() {
        synchronized (this) {
            if (!away) {
                return;
            }
            away = false;
            stopPinging();
        }
        log.info("The database is back");
        for (Runnable work : whenBack) {
            try {
                work.run();
            } catch (RuntimeException e) {
                log.error("What was to be done once the database is back failed", e);
            }
        }
    }

    /** At once, as it may have been a hiccup, and then at even intervals however long each answer takes. */
    private void pingUntilBack() {
        try {
            while (!Thread.currentThread().isInterrupted()) {
                long from = System.nanoTime();
                if (ping()) {
                    return;
                }
                Thread.sleep(Math.max(0, pingEvery.toMillis() - (System.nanoTime() - from) / 1_000_000));
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt(); // it is back, or the app stops
        }
    }

    private void stopPinging() {
        if (pinging != null && pinging != Thread.currentThread()) {
            pinging.interrupt();
        }
        pinging = null;
    }

    @Override
    public synchronized void close() {
        closed = true;
        stopPinging();
    }

    /** Whether all of the pool's connections are in use, so that one was waited for in vain for that reason. */
    private static boolean isUsedUp(DataSource pool) {
        try {
            if (!pool.isWrapperFor(HikariDataSource.class)) {
                return false;
            }
            HikariDataSource hikari = pool.unwrap(HikariDataSource.class);
            HikariPoolMXBean connections = hikari.getHikariPoolMXBean();
            return connections != null && connections.getActiveConnections() >= hikari.getMaximumPoolSize();
        } catch (SQLException e) {
            return false;
        }
    }

    private final class Watched extends DelegatingDataSource {

        Watched(DataSource pool) {
            super(pool);
        }

        @Override
        public @NonNull Connection getConnection() throws SQLException {
            if (away) {
                throw new SQLTransientConnectionException("The database is away");
            }
            DataSource pool = obtainTargetDataSource();
            boolean wasUsedUp = isUsedUp(pool);
            try {
                return super.getConnection();
            } catch (SQLException e) {
                if (DatabaseAway.is(e)) {
                    if (wasUsedUp || isUsedUp(pool)) {
                        usedUp(e);
                    } else {
                        lost(e);
                    }
                }
                throw e;
            }
        }
    }
}
