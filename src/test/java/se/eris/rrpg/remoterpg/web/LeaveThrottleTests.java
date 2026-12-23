package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** How many who have just joined may leave a campaign within an hour, whoever they are. */
class LeaveThrottleTests {

    private final Clock clock = mock(Clock.class);
    private final LeaveThrottle throttle = new LeaveThrottle(2, clock);
    private final UUID campaign = UUID.randomUUID();

    private void at(Duration sinceTheFirst) {
        when(clock.instant()).thenReturn(Instant.EPOCH.plus(sinceTheFirst));
    }

    @Test
    void soManyLeaveACampaignInAnHour_andMoreOnceTheFirstLeftLongerAgo() {
        for (int minute : new int[]{0, 10}) {
            at(Duration.ofMinutes(minute));
            throttle.require(campaign, fresh());
            throttle.left(campaign, fresh());
        }

        at(Duration.ofMinutes(59));
        assertThatExceptionOfType(ResponseStatusException.class).isThrownBy(() -> throttle.require(campaign, null))
                .satisfies(e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThatCode(() -> throttle.require(UUID.randomUUID(), fresh())).as("another campaign")
                .doesNotThrowAnyException();

        at(Duration.ofMinutes(60));
        assertThatCode(() -> throttle.require(campaign, fresh())).doesNotThrowAnyException();
    }

    /** A place made just now, as the clock is. */
    private Instant fresh() {
        return clock.instant().minusSeconds(1);
    }

    /** A guest with the invitation code joining and leaving in a row does not keep the members in. */
    @Test
    void aMemberOfLongerThanAnHourLeaves_andIsNotCounted() {
        at(Duration.ofHours(3));
        Instant twoHoursAgo = clock.instant().minus(Duration.ofHours(2));
        for (int i = 0; i < 2; i++) {
            throttle.require(campaign, fresh());
            throttle.left(campaign, fresh());
        }

        assertThatCode(() -> throttle.require(campaign, twoHoursAgo)).doesNotThrowAnyException();
        throttle.left(campaign, twoHoursAgo);
        assertThatCode(() -> throttle.require(campaign, twoHoursAgo)).as("not counted").doesNotThrowAnyException();
        assertThatExceptionOfType(ResponseStatusException.class).isThrownBy(() -> throttle.require(campaign, fresh()))
                .satisfies(e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void aCampaignNobodyLeftLatelyIsForgotten() {
        at(Duration.ZERO);
        throttle.left(campaign, null);
        throttle.sweep();
        assertThat(throttle.campaigns()).isEqualTo(1);

        at(Duration.ofHours(1));
        throttle.sweep();
        assertThat(throttle.campaigns()).isZero();
    }
}
