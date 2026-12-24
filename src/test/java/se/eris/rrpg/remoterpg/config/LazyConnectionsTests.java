package se.eris.rrpg.remoterpg.config;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.Ordered;
import org.springframework.jdbc.datasource.DelegatingDataSource;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The data source the application uses takes a connection from the pool only when a statement is sent, and knows what
 * a connection is like from the pool's settings, without asking the database.
 */
class LazyConnectionsTests {

    /** A pool that is never asked to connect: its settings are all that is read of it. */
    private final HikariDataSource hikari = new HikariDataSource();
    private final Connection taken = mock(Connection.class);
    private final AtomicInteger connections = new AtomicInteger();

    /** The pool, counting the connections taken from it, each of which is {@link #taken}. */
    private final DataSource pool = new DelegatingDataSource(hikari) {
        @Override
        public Connection getConnection() {
            connections.incrementAndGet();
            return taken;
        }
    };

    LazyConnectionsTests() {
        hikari.setAutoCommit(false);
    }

    @AfterEach
    void closeThePool() {
        hikari.close();
    }

    @Test
    void aTransactionThatSendsNoStatementTakesNoConnection() throws SQLException {
        DataSource lazy = LazyConnections.lazy(pool);

        try (Connection connection = lazy.getConnection()) {
            connection.setReadOnly(true);
            assertThat(connection.isReadOnly()).isTrue();
            connection.commit();
            connection.setReadOnly(false);
        }

        assertThat(connections).hasValue(0);
    }

    @Test
    void whatAConnectionIsLikeIsKnownFromThePoolsSettings() throws SQLException {
        try (Connection connection = LazyConnections.lazy(pool).getConnection()) {
            assertThat(connection.getAutoCommit()).isFalse();
            assertThat(connection.getTransactionIsolation()).isEqualTo(Connection.TRANSACTION_READ_COMMITTED);
        }
        hikari.setTransactionIsolation("TRANSACTION_SERIALIZABLE");
        try (Connection connection = LazyConnections.lazy(pool).getConnection()) {
            assertThat(connection.getTransactionIsolation()).isEqualTo(Connection.TRANSACTION_SERIALIZABLE);
        }

        assertThat(connections).hasValue(0);
    }

    @Test
    void theFirstStatementTakesAConnection_readOnlyWhenTheTransactionIs() throws SQLException {
        PreparedStatement statement = mock(PreparedStatement.class);
        when(taken.prepareStatement("select 1")).thenReturn(statement);

        try (Connection connection = LazyConnections.lazy(pool).getConnection()) {
            connection.setReadOnly(true);
            assertThat(connection.prepareStatement("select 1")).isSameAs(statement);
            connection.prepareStatement("select 1");
        }

        assertThat(connections).hasValue(1);
        verify(taken).setReadOnly(true);
        verify(taken).close();
    }

    /**
     * Spring sorts the bean post processors before it makes them, by the type their bean methods declare: one declared
     * as a plain post processor would have no order, and come before or after the tests' own by chance.
     */
    @Test
    void itIsDeclaredWithItsOrder_theLastOfAll() throws NoSuchMethodException {
        assertThat(LazyConnections.class.getDeclaredMethod("lazyConnectionsOfThePool").getReturnType())
                .matches(Ordered.class::isAssignableFrom, "has an order");
        assertThat(LazyConnections.lazyConnectionsOfThePool().getOrder()).isEqualTo(Ordered.LOWEST_PRECEDENCE);
    }

    @Test
    void aDataSourceThatIsLazyAlreadyIsLeftAsItIs() {
        DataSource lazy = LazyConnections.lazy(pool);
        Object processed = LazyConnections.lazyConnectionsOfThePool().postProcessAfterInitialization(lazy, "dataSource");
        Object wrapped = LazyConnections.lazyConnectionsOfThePool().postProcessAfterInitialization(pool, "dataSource");
        Object other = LazyConnections.lazyConnectionsOfThePool().postProcessAfterInitialization("a bean", "other");

        assertThat(processed).isSameAs(lazy);
        assertThat(wrapped).isNotSameAs(pool).isInstanceOf(DataSource.class);
        assertThat(other).isEqualTo("a bean");
    }
}
