package se.eris.rrpg.remoterpg;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.datasource.DelegatingDataSource;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.test.context.DynamicPropertyRegistrar;

import javax.sql.DataSource;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Counts the connections taken from the database's pool and the statements prepared on them, Hibernate's and plain
 * SQL's alike: for tests of what reaches the database ("nothing", "one insert"). Import it with the
 * {@link TestcontainersConfiguration}; {@link Counter} is a bean.
 */
@TestConfiguration(proxyBeanMethods = false)
public class CountedSql {

    @Bean
    static Counter sqlCounter() {
        return new Counter();
    }

    /** Spring Session deletes the expired sessions at every full minute, which would be counted as a test's doing. */
    @Bean
    static DynamicPropertyRegistrar noSessionCleanup() {
        return registry -> registry.add("spring.session.jdbc.cleanup-cron", () -> Scheduled.CRON_DISABLED);
    }

    @Bean
    static BeanPostProcessor countingDataSource(ObjectProvider<Counter> counter) {
        return new BeanPostProcessor() {
            @Override
            public Object postProcessAfterInitialization(Object bean, String name) {
                return bean instanceof DataSource dataSource && !(bean instanceof Counted)
                        ? counter.getObject().wrap(dataSource) : bean;
            }
        };
    }

    /** A data source that counts. */
    private interface Counted {
    }

    /** What reached the database since the last {@link #clear()}. */
    public static final class Counter {

        private final AtomicLong connections = new AtomicLong();
        private final List<String> statements = new CopyOnWriteArrayList<>();

        public void clear() {
            connections.set(0);
            statements.clear();
        }

        /** How many connections were taken from the pool. */
        public long connections() {
            return connections.get();
        }

        /** The SQL of each statement prepared, in order. */
        public List<String> statements() {
            return List.copyOf(statements);
        }

        private DataSource wrap(DataSource dataSource) {
            class CountingDataSource extends DelegatingDataSource implements Counted {
                CountingDataSource() {
                    super(dataSource);
                }

                @Override
                public Connection getConnection() throws SQLException {
                    return counted(super.getConnection());
                }

                @Override
                public Connection getConnection(String username, String password) throws SQLException {
                    return counted(super.getConnection(username, password));
                }
            }
            return new CountingDataSource();
        }

        private Connection counted(Connection connection) {
            connections.incrementAndGet();
            return (Connection) Proxy.newProxyInstance(Connection.class.getClassLoader(),
                    new Class<?>[]{Connection.class}, (_, method, args) -> {
                        switch (method.getName()) {
                            case "prepareStatement", "prepareCall" -> statements.add((String) args[0]);
                            case "createStatement" -> statements.add("(a statement without SQL)");
                            default -> {
                            }
                        }
                        try {
                            return method.invoke(connection, args);
                        } catch (InvocationTargetException e) {
                            throw e.getCause();
                        }
                    });
        }
    }
}
