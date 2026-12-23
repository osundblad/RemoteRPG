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

/** How many may leave a campaign within an hour, whoever they are. */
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
            throttle.require(campaign);
            throttle.left(campaign);
        }

        at(Duration.ofMinutes(59));
        assertThatExceptionOfType(ResponseStatusException.class).isThrownBy(() -> throttle.require(campaign))
                .satisfies(e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThatCode(() -> throttle.require(UUID.randomUUID())).as("another campaign").doesNotThrowAnyException();

        at(Duration.ofMinutes(60));
        assertThatCode(() -> throttle.require(campaign)).doesNotThrowAnyException();
    }

    @Test
    void aCampaignNobodyLeftLatelyIsForgotten() {
        at(Duration.ZERO);
        throttle.left(campaign);
        throttle.sweep();
        assertThat(throttle.campaigns()).isEqualTo(1);

        at(Duration.ofHours(1));
        throttle.sweep();
        assertThat(throttle.campaigns()).isZero();
    }
}
