package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import static org.assertj.core.api.Assertions.assertThat;

/** How many threads work out what is in view, as a server is told. */
class FogPropertiesTests {

    private final ApplicationContextRunner app =
            new ApplicationContextRunner().withUserConfiguration(SchedulingConfig.class);

    private static int threads(ThreadPoolTaskExecutor executor) {
        assertThat(executor.getMaxPoolSize()).isEqualTo(executor.getCorePoolSize());
        return executor.getCorePoolSize();
    }

    @Test
    void thereAreTwo_andHalfTheProcessorsForRequests_whenNothingIsSaid() {
        int half = Math.max(2, Runtime.getRuntime().availableProcessors() / 2);

        app.run(context -> {
            assertThat(threads(context.getBean("fogExecutor", ThreadPoolTaskExecutor.class))).isEqualTo(2);
            assertThat(threads(context.getBean("heavyFogExecutor", ThreadPoolTaskExecutor.class))).isEqualTo(2);
            assertThat(threads(context.getBean("fogRequestExecutor", ThreadPoolTaskExecutor.class))).isEqualTo(half);
        });
    }

    @Test
    void thereAreAsManyAsIsSaid() {
        app.withPropertyValues("rrpg.fog.threads=5", "rrpg.fog.request-threads=7").run(context -> {
            assertThat(threads(context.getBean("fogExecutor", ThreadPoolTaskExecutor.class))).isEqualTo(5);
            assertThat(threads(context.getBean("heavyFogExecutor", ThreadPoolTaskExecutor.class))).isEqualTo(5);
            assertThat(threads(context.getBean("fogRequestExecutor", ThreadPoolTaskExecutor.class))).isEqualTo(7);
        });
    }

    /** As Compose passes one on that is not in the env file. */
    @Test
    void anEmptyNumberIsNone() {
        app.withPropertyValues("rrpg.fog.request-threads=").run(context ->
                assertThat(context.getBean(FogProperties.class)).isEqualTo(FogProperties.DEFAULTS));
    }

    @ParameterizedTest
    @ValueSource(strings = {"threads=1", "threads=0", "threads=257", "request-threads=1", "request-threads=257"})
    void theAppDoesNotStartWithTooFewOrTooMany(String setting) {
        app.withPropertyValues("rrpg.fog." + setting).run(context -> assertThat(context).getFailure().rootCause()
                .hasMessage("rrpg.fog." + setting.substring(0, setting.indexOf('=')) + " must be from 2 to 256"));
    }
}
