package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.util.unit.DataSize;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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

    @Test
    void theLogsThatWaitMayTakeAsMuchAsIsSaid() {
        app.run(context -> assertThat(context.getBean(StoreProperties.class).logsInMemory().toMegabytes())
                .isEqualTo(32));
        app.withPropertyValues("rrpg.store.logs-in-memory=40MB").run(context ->
                assertThat(context.getBean(StoreProperties.class).logsInMemory().toMegabytes()).isEqualTo(40));
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-1MB", "15MB", "257MB", "16GB"})
    void theAppDoesNotStartWithLessRoomForAllLogsThanOneCampaignsMayTake(String room) {
        app.withPropertyValues("rrpg.store.logs-in-memory=" + room)
                .run(context -> assertThat(context).getFailure().rootCause()
                        .hasMessage("rrpg.store.logs-in-memory must be from 16MB to 256MB"));
    }

    /** The play state that waits beside the logs has to outlast an outage, and is saved with them at a stop. */
    @Test
    void theLogsMayTakeASixteenthOfTheMemoryAtMost_butTheDefaultAlways() {
        long gigabyte = DataSize.ofGigabytes(1).toBytes();

        assertThatCode(() -> StoreProperties.requireRoomFor(DataSize.ofMegabytes(64), gigabyte))
                .doesNotThrowAnyException();
        assertThatThrownBy(() -> StoreProperties.requireRoomFor(DataSize.ofMegabytes(65), gigabyte))
                .hasMessage("rrpg.store.logs-in-memory must be at most a sixteenth of the memory the app may use, "
                        + "here 64MB");
        assertThatCode(() -> StoreProperties.requireRoomFor(DataSize.ofMegabytes(32), gigabyte / 8))
                .doesNotThrowAnyException();
    }
}
