package se.eris.rrpg.remoterpg;

import org.springframework.boot.test.util.TestPropertyValues;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.test.context.ContextConfigurationAttributes;
import org.springframework.test.context.ContextCustomizer;
import org.springframework.test.context.ContextCustomizerFactory;
import org.springframework.test.context.MergedContextConfiguration;

import java.util.List;

/**
 * Has every test's server listen on this machine's loopback address alone, where the tests send their requests. On
 * every address, the system may give it a port that another program has on the loopback address already, and the
 * tests' requests then go to that program.
 * <p>
 * Named in {@code META-INF/spring.factories}, which Spring's tests read, so it holds for every test class; the
 * development server does not read it (it has its {@code loopback} profile).
 */
class LoopbackTestServers implements ContextCustomizerFactory {

    @Override
    public ContextCustomizer createContextCustomizer(Class<?> testClass,
                                                     List<ContextConfigurationAttributes> attributes) {
        return new ServerAddress("127.0.0.1");
    }

    /** A record, so that it is equal for every test class and they go on sharing their contexts. */
    private record ServerAddress(String address) implements ContextCustomizer {

        @Override
        public void customizeContext(ConfigurableApplicationContext context, MergedContextConfiguration merged) {
            TestPropertyValues.of("server.address=" + address).applyTo(context);
        }
    }
}
