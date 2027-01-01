package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

/** What a server may be told about how the play state is kept. */
class StorePropertiesTests {

    private final ApplicationContextRunner app = new ApplicationContextRunner().withUserConfiguration(Settings.class);

    @Configuration
    @EnableConfigurationProperties(StoreProperties.class)
    static class Settings {
    }

    @Test
    void aWriteWaitsTwoSecondsForALockedRowWhenNothingIsSaid() {
        app.run(context -> assertThat(context.getBean(StoreProperties.class).lockWait())
                .isEqualTo(Duration.ofSeconds(2)));
    }

    @ParameterizedTest
    @ValueSource(strings = {"1ms", "200ms", "3999ms"})
    void theWaitForALockedRowCanBeSet(String wait) {
        app.withPropertyValues("rrpg.store.lock-wait=" + wait)
                .run(context -> assertThat(context.getBean(StoreProperties.class).lockWait().toMillis() + "ms")
                        .isEqualTo(wait));
    }

    /** Less than a millisecond would be sent as zero, with which the database waits without a limit. */
    @ParameterizedTest
    @ValueSource(strings = {"0s", "-1s", "999us", "4s", "1m"})
    void theAppDoesNotStartWithAWaitThatIsNoneOrAsLongAsACommits(String wait) {
        app.withPropertyValues("rrpg.store.lock-wait=" + wait)
                .run(context -> assertThat(context).getFailure().rootCause()
                        .hasMessage("rrpg.store.lock-wait must be from 1 ms to less than 4000 ms"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"flush-delay", "campaign-idle"})
    void theAppDoesNotStartWithANegativeDelay(String setting) {
        app.withPropertyValues("rrpg.store." + setting + "=-1s")
                .run(context -> assertThat(context).getFailure().rootCause()
                        .hasMessage("rrpg.store durations must not be negative"));
    }
}
