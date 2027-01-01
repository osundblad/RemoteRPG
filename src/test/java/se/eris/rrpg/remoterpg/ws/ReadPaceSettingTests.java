package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.util.unit.DataSize;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** How fast a connection is read, as a server is told. */
class ReadPaceSettingTests {

    private static final long SECOND = 1_000_000_000L;

    @ParameterizedTest
    @ValueSource(strings = {"256KB", "512KB", "1GB"})
    void soMuchIsReadAtOnce_andAsMuchASecondAfterThat(String setting) {
        long pace = ReadingPace.requirePace(DataSize.parse(setting));
        AtomicLong now = new AtomicLong();
        ReadingPace reading = new ReadingPace(
                new ReadingWork(now::get, 4).share(UUID.randomUUID(), UUID.randomUUID()), pace, now::get);

        assertThat(reading.taken(pace)).as("at once").isZero();
        assertThat(reading.taken(pace / 2)).as("half a second's more").isEqualTo(SECOND / 2);
        now.addAndGet(100 * SECOND); // idle for long
        reading.begins();
        assertThat(reading.taken(pace)).as("all of it may come again").isZero();
        assertThat(reading.taken(pace)).as("but no more").isEqualTo(SECOND);
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-1MB", "255KB", "1025MB"})
    void theAppDoesNotStartWithAPaceThatIsNone(String setting) {
        ReadingWork work = new ReadingWork();
        DataSize pace = DataSize.parse(setting);

        assertThatThrownBy(() -> new PacedUpgradeStrategy(work, pace)).isInstanceOf(IllegalArgumentException.class)
                .hasMessage("rrpg.websocket.read-pace must be from 256KB to 1GB");
    }

    @Test
    void itIsTwoMegabytesWhenNothingIsSaid() {
        assertThat(PacedUpgradeStrategy.READ_PACE).endsWith(":2MB}");
    }
}
