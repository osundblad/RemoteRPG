package se.eris.rrpg.remoterpg.config;

import com.zaxxer.hikari.HikariConfig;
import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.jdbc.datasource.LazyConnectionDataSourceProxy;
import se.eris.rrpg.remoterpg.store.DatabaseWatch;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;

/**
 * A connection is taken from the database's pool only once a statement is sent on it. A transaction that sends none
 * (a move, a drawing or a change of hit points, kept in memory and written later, see {@code rrpg.store}; a measure, a
 * ping or a read of the board, which only read what is in memory) then takes none, so it neither waits for the pool
 * nor for a database that is slow or away. Without this a read-only transaction took one as it began: to mark a
 * connection read-only Spring asks Hibernate for it at once (see {@code HibernateJpaDialect.beginTransaction}).
 * While the database is away, one that is needed is refused at once (see {@link DatabaseWatch}).
 */
@Configuration(proxyBeanMethods = false)
class LazyConnections {

    /**
     * The pool behind a data source that asks it for a connection only when one is needed. Declared as what it is, not
     * as a {@link BeanPostProcessor}: Spring goes by the declared type to tell whether a post processor has an order.
     */
    @Bean
    static @NonNull OfThePool lazyConnectionsOfThePool() {
        return new OfThePool();
    }

    /** Knows when the pool's database is away; made with the post processor, which exists before any other bean. */
    @Bean
    static @NonNull DatabaseWatch databaseWatch(OfThePool lazyConnectionsOfThePool) {
        return lazyConnectionsOfThePool.watch;
    }

    /**
     * Last of the bean post processors with an order, so that what the others put around the pool (the tests' count of
     * the connections taken) is asked only when a connection is really taken.
     */
    static final class OfThePool implements BeanPostProcessor, Ordered {

        private final DatabaseWatch watch = new DatabaseWatch();

        @Override
        public Object postProcessAfterInitialization(@NonNull Object bean, @NonNull String name) {
            return bean instanceof DataSource pool && !(bean instanceof LazyConnectionDataSourceProxy)
                    ? lazy(pool, watch.watched(pool)) : bean;
        }

        @Override
        public int getOrder() {
            return Ordered.LOWEST_PRECEDENCE;
        }
    }

    /**
     * The data source that takes a connection from the pool at the first statement. What a connection is like before
     * anybody changed it is told here, as the pool is set up, so that nothing is asked of the database to find out:
     * whether it commits by itself, and how its transactions are kept apart (Postgres' own choice unless the pool
     * names another).
     */
    static @NonNull DataSource lazy(DataSource pool) {
        return lazy(pool, pool);
    }

    /** {@link #lazy(DataSource)}, which takes the connections from {@code watched}, the pool being watched. */
    private static @NonNull DataSource lazy(DataSource pool, DataSource watched) {
        LazyConnectionDataSourceProxy lazy = new LazyConnectionDataSourceProxy();
        lazy.setTargetDataSource(watched);
        HikariConfig settings = settingsOf(pool);
        if (settings != null) {
            lazy.setDefaultAutoCommit(settings.isAutoCommit());
            if (settings.getTransactionIsolation() == null) {
                lazy.setDefaultTransactionIsolation(Connection.TRANSACTION_READ_COMMITTED);
            } else {
                lazy.setDefaultTransactionIsolationName(settings.getTransactionIsolation());
            }
        }
        lazy.afterPropertiesSet();
        return lazy;
    }

    /** The pool's settings; null for a data source that is no Hikari pool, whose connections tell them themselves. */
    private static HikariConfig settingsOf(DataSource pool) {
        try {
            return pool.isWrapperFor(HikariConfig.class) ? pool.unwrap(HikariConfig.class) : null;
        } catch (SQLException e) {
            return null;
        }
    }
}
