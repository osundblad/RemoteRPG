package se.eris.rrpg.remoterpg;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.core.Ordered;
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
 * {@link TestcontainersConfiguration}; {@link Counter} is a bean. What the application's {@code @Scheduled} tasks do
 * is left out: they run on their own timer (the session reminders every minute), and a test that happened to run
 * meanwhile counted their reads as its own. So is the reading of all ids after the start (see {@code KnownIds}).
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

    /** Declared as what it is: Spring goes by the declared type to tell whether a post processor has an order. */
    @Bean
    static Counting countingDataSource(ObjectProvider<Counter> counter) {
        return new Counting(counter);
    }

    /**
     * Counts around the pool itself, before the application puts its own data source around it, which takes a
     * connection from the pool only when a statement is sent (see {@code LazyConnections}, whose order is the last):
     * so a connection counted here is one really taken.
     */
    record Counting(ObjectProvider<Counter> counter) implements BeanPostProcessor, Ordered {

        @Override
        public Object postProcessAfterInitialization(Object bean, String name) {
            return bean instanceof DataSource dataSource && !(bean instanceof Counted)
                    ? counter.getObject().wrap(dataSource) : bean;
        }

        @Override
        public int getOrder() {
            return 0;
        }
    }

    /** A data source that counts. */
    private interface Counted {
    }

    /** The start of the names of the threads the {@code @Scheduled} tasks run on (see {@code SchedulingConfig}). */
    private static final String SCHEDULED_TASKS = "app-scheduler-";

    /** The thread the ids are read on. */
    private static final String IDS_READ = "known-ids";

    /** Whether this is a {@code @Scheduled} task's doing, or the reading of the ids, rather than a test's. */
    private static boolean scheduled() {
        String thread = Thread.currentThread().getName();
        return thread.startsWith(SCHEDULED_TASKS) || thread.equals(IDS_READ);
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
            if (!scheduled()) {
                connections.incrementAndGet();
            }
            return (Connection) Proxy.newProxyInstance(Connection.class.getClassLoader(),
                    new Class<?>[]{Connection.class}, (_, method, args) -> {
                        switch (scheduled() ? "" : method.getName()) {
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
