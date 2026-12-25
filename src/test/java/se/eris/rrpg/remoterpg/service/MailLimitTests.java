package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** How many emails are sent within a day, and to one address. */
class MailLimitTests {

    private static final Instant START = Instant.parse("2026-12-25T12:00:00Z");

    private final Clock clock = mock(Clock.class);

    private MailLimit limit(int most) {
        at(Duration.ZERO);
        return new MailLimit(most, clock);
    }

    private void at(Duration sinceStart) {
        when(clock.instant()).thenReturn(START.plus(sinceStart));
    }

    @Test
    void soManyGoToEverybodyTogether_untilTheOldestIsADayOld() {
        MailLimit limit = limit(2);
        assertThat(limit.take("ada@example.com")).isNotNull();
        at(Duration.ofHours(1));
        assertThat(limit.take("bob@example.com")).isNotNull();
        assertThat(limit.take("cecilia@example.com")).isNull();

        at(Duration.ofDays(1).minusSeconds(1));
        assertThat(limit.take("cecilia@example.com")).isNull();
        at(Duration.ofDays(1));
        assertThat(limit.take("cecilia@example.com")).isNotNull();
        assertThat(limit.take("cecilia@example.com")).as("the second one's hour").isNull();
    }

    /** So one address, signed up with over and over, does not use up what there is for the others. */
    @Test
    void oneAddressGetsItsShareOnly() {
        MailLimit limit = limit(100);
        for (int n = 0; n < MailLimit.MOST_TO_ONE; n++) {
            assertThat(limit.take("eve@example.com")).isNotNull();
        }

        assertThat(limit.take("eve@example.com")).isNull();
        assertThat(limit.take("EVE@example.com")).as("the same mailbox").isNull();
        assertThat(limit.take("ada@example.com")).isNotNull();
    }

    @Test
    void oneGivenBackDoesNotCount_andOnlyThatOne() {
        MailLimit limit = limit(2);
        MailLimit.Counted first = limit.take("ada@example.com");
        limit.take("ada@example.com");

        limit.giveBack(first);
        limit.giveBack(first);

        assertThat(limit.take("ada@example.com")).isNotNull();
        assertThat(limit.take("ada@example.com")).isNull();
    }

    @Test
    void noneIsSentWithALimitOfNone() {
        assertThat(limit(0).take("ada@example.com")).isNull();
    }
}
