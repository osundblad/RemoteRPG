package se.eris.rrpg.remoterpg.store;

import com.zaxxer.hikari.HikariDataSource;
import com.zaxxer.hikari.HikariPoolMXBean;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.datasource.AbstractDataSource;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The first who waits in vain for a connection finds out that the database is away; the others are refused at once,
 * until it answers one of the pings.
 */
class DatabaseWatchTests {

    private final Connection connection = mock(Connection.class);
    private final AtomicInteger asked = new AtomicInteger();
    private final AtomicInteger backs = new AtomicInteger();
    private final AtomicBoolean lost = new AtomicBoolean();
    private volatile SQLException failure;

    private final DataSource pool = new AbstractDataSource() {
        @Override
        public Connection getConnection() throws SQLException {
            // Read before it counts: a test that waited for the count may change it at once
            SQLException answer = failure;
            asked.incrementAndGet();
            if (lost.getAndSet(false)) {
                throw new SQLTransientConnectionException("away for the first who asks");
            }
            if (answer != null) {
                throw answer;
            }
            return connection;
        }

        @Override
        public Connection getConnection(String username, String password) throws SQLException {
            return getConnection();
        }
    };

    /** Its own pings come long after the test, but for the first, which it sends at once. */
    private DatabaseWatch watch = new DatabaseWatch(Duration.ofHours(1));

    DatabaseWatchTests() throws SQLException {
        when(connection.isValid(anyInt())).thenReturn(true);
    }

    @AfterEach
    void stopPinging() {
        watch.close();
    }

    private static void await(BooleanSupplier condition) {
        long until = System.nanoTime() + Duration.ofSeconds(10).toNanos();
        while (!condition.getAsBoolean()) {
            assertThat(System.nanoTime()).as("waited too long").isLessThan(until);
            Thread.onSpinWait();
        }
    }

    /** The one that finds out, and the ping it causes. */
    private void findOut(DataSource watched) {
        assertThatThrownBy(watched::getConnection).isSameAs(failure);
        await(() -> asked.get() == 2);
    }

    @Test
    void whileItIsThereEverybodyGetsAConnection() throws SQLException {
        DataSource watched = watch.watched(pool);

        assertThat(watched.getConnection()).isSameAs(connection);
        assertThat(watched.getConnection()).isSameAs(connection);

        assertThat(watch.isAway()).isFalse();
        assertThat(asked).hasValue(2);
    }

    @Test
    void onceOneWaitedInVainTheOthersAreRefusedAtOnce_untilItAnswersAPing() throws SQLException {
        DataSource watched = watch.watched(pool);
        watch.whenBack(backs::incrementAndGet);
        failure = new SQLTransientConnectionException("not available, request timed out after 3000ms");
        findOut(watched);

        assertThat(watch.isAway()).isTrue();
        assertThatThrownBy(watched::getConnection).satisfies(e ->
                assertThat(DatabaseAway.gaveNoConnection(e)).isTrue());
        assertThat(asked).as("the pool was not asked").hasValue(2);
        assertThat(watch.ping()).isFalse();
        assertThat(backs).hasValue(0);

        failure = null;
        assertThat(watch.ping()).isTrue();

        assertThat(watch.isAway()).isFalse();
        assertThat(backs).hasValue(1);
        assertThat(watched.getConnection()).isSameAs(connection);
        assertThat(watch.ping()).as("asked while it is there").isTrue();
        assertThat(backs).as("told once each time it comes back").hasValue(1);
    }

    @Test
    void itAsksByItselfUntilTheDatabaseIsBack_eachTimeItGoesAway() {
        watch = new DatabaseWatch(Duration.ofMillis(5));
        DataSource watched = watch.watched(pool);
        watch.whenBack(() -> {
            throw new IllegalStateException("this one fails, the next is told all the same");
        });
        watch.whenBack(backs::incrementAndGet);
        for (int time = 1; time <= 2; time++) {
            int before = asked.get();
            failure = new SQLTransientConnectionException("away");
            assertThatThrownBy(watched::getConnection).isSameAs(failure);
            await(() -> asked.get() >= before + 4);
            assertThat(watch.isAway()).isTrue();

            failure = null;
            int backAgain = time;
            await(() -> backs.get() == backAgain);
            assertThat(watch.isAway()).isFalse();
        }
    }

    @Test
    void aConnectionThatDoesNotAnswerIsNotTheDatabaseBack() throws SQLException {
        DataSource watched = watch.watched(pool);
        failure = new SQLTransientConnectionException("away");
        findOut(watched);
        failure = null;
        when(connection.isValid(anyInt())).thenReturn(false);

        assertThat(watch.ping()).isFalse();

        assertThat(watch.isAway()).isTrue();
    }

    @Test
    void anotherFailureIsNoOutage() {
        DataSource watched = watch.watched(pool);
        failure = new SQLException("interrupted while waiting for a connection");

        assertThatThrownBy(watched::getConnection).isSameAs(failure);

        assertThat(watch.isAway()).isFalse();
        assertThat(asked).hasValue(1);
    }

    /** A pool of ten that gives no connection. */
    private static HikariDataSource hikari(HikariPoolMXBean connections) throws SQLException {
        HikariDataSource pool = mock(HikariDataSource.class);
        when(pool.isWrapperFor(HikariDataSource.class)).thenReturn(true);
        when(pool.unwrap(HikariDataSource.class)).thenReturn(pool);
        when(pool.getHikariPoolMXBean()).thenReturn(connections);
        when(pool.getMaximumPoolSize()).thenReturn(10);
        when(pool.getConnection()).thenThrow(new SQLTransientConnectionException("request timed out"));
        return pool;
    }

    /** Everybody else would be refused for a few who hold all connections, who give them back in turn. */
    @Test
    void aPoolWhoseConnectionsAreAllInUseIsNoOutage_oneThatHasSomeLeftIs() throws SQLException {
        HikariPoolMXBean connections = mock(HikariPoolMXBean.class);
        DataSource watched = watch.watched(hikari(connections));

        when(connections.getActiveConnections()).thenReturn(10);
        assertThatThrownBy(watched::getConnection).isInstanceOf(SQLTransientConnectionException.class);
        assertThat(watch.isAway()).isFalse();

        when(connections.getActiveConnections()).thenReturn(9);
        assertThatThrownBy(watched::getConnection).isInstanceOf(SQLTransientConnectionException.class);
        assertThat(watch.isAway()).isTrue();
    }

    /** One that is handed on counts as free for a moment, which may be just when the wait has failed. */
    @Test
    void aPoolUsedUpWhenTheWaitBeganIsNoOutage_thoughOneIsFreeForAMomentAfterIt() throws SQLException {
        HikariPoolMXBean connections = mock(HikariPoolMXBean.class);
        DataSource watched = watch.watched(hikari(connections));
        when(connections.getActiveConnections()).thenReturn(10, 9);

        assertThatThrownBy(watched::getConnection).isInstanceOf(SQLTransientConnectionException.class);

        assertThat(watch.isAway()).isFalse();
    }

    @Test
    void aPingThatFindsAllConnectionsInUseEndsAnOutageThatWasNone() throws SQLException {
        HikariPoolMXBean connections = mock(HikariPoolMXBean.class);
        DataSource watched = watch.watched(hikari(connections));
        when(connections.getActiveConnections()).thenReturn(9, 9, 10);
        watch.whenBack(backs::incrementAndGet);

        assertThatThrownBy(watched::getConnection).isInstanceOf(SQLTransientConnectionException.class);

        await(() -> backs.get() == 1);
        assertThat(watch.isAway()).isFalse();
    }

    /** Nothing but a ping ends an outage, so one that fails in a way nobody thought of must not be the last. */
    @Test
    void itGoesOnAskingWhateverAPingFailsWith() throws SQLException {
        watch = new DatabaseWatch(Duration.ofMillis(5));
        DataSource watched = watch.watched(pool);
        when(connection.isValid(anyInt())).thenThrow(new IllegalStateException("the driver failed")).thenReturn(true);
        lost.set(true);

        assertThatThrownBy(watched::getConnection).isInstanceOf(SQLTransientConnectionException.class);

        await(() -> !watch.isAway());
        verify(connection, times(2)).isValid(anyInt());
    }

    @Test
    void onceClosedItWatchesNoMore() {
        DataSource watched = watch.watched(pool);
        watch.close();
        failure = new SQLTransientConnectionException("away");

        assertThatThrownBy(watched::getConnection).isSameAs(failure);

        assertThat(watch.isAway()).isFalse();
        assertThat(asked).hasValue(1);
    }

    @Test
    void withoutAPoolItKnowsNothingToAsk() {
        assertThat(watch.ping()).isTrue();
    }
}
