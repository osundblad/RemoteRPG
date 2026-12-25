package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** How many emails are sent within a day, and to one address. */
@ExtendWith(OutputCaptureExtension.class)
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
    void soManyGoToEverybodyNotApproved_untilTheOldestIsADayOld() {
        MailLimit limit = limit(4);
        assertThat(limit.take("ada@example.com", false)).isNotNull();
        at(Duration.ofHours(1));
        assertThat(limit.take("bob@example.com", false)).isNotNull();
        assertThat(limit.take("cecilia@example.com", false)).isNull();

        at(Duration.ofDays(1).minusSeconds(1));
        assertThat(limit.take("cecilia@example.com", false)).isNull();
        at(Duration.ofDays(1));
        assertThat(limit.take("cecilia@example.com", false)).isNotNull();
        assertThat(limit.take("cecilia@example.com", false)).as("the second one's hour").isNull();
    }

    /** So one address, signed up with over and over, does not use up what there is for the others. */
    @Test
    void oneAddressGetsItsShareOnly() {
        MailLimit limit = limit(100);
        for (int n = 0; n < MailLimit.MOST_TO_ONE; n++) {
            assertThat(limit.take("eve@example.com", false)).isNotNull();
        }

        assertThat(limit.take("eve@example.com", false)).isNull();
        assertThat(limit.take("EVE@example.com", false)).as("the same mailbox").isNull();
        assertThat(limit.take("ada@example.com", false)).isNotNull();
    }

    /** So a few addresses that get many do not keep the first one from somebody else. */
    @Test
    void theSecondHalfIsForAddressesThatHadNone() {
        MailLimit limit = limit(80);
        for (int n = 0; n < 40; n++) {
            limit.take("eve" + n % 4 + "@example.com", false);
        }

        assertThat(limit.take("ada@example.com", false)).isNotNull();
        assertThat(limit.take("ada@example.com", false)).as("a second one").isNull();
        for (int n = 0; n < 19; n++) {
            assertThat(limit.take("bob" + n + "@example.com", false)).isNotNull();
        }
        assertThat(limit.take("cecilia@example.com", false)).as("all are used").isNull();
        at(Duration.ofDays(1));
        assertThat(limit.take("ada@example.com", false)).isNotNull();
    }

    /** Anybody can sign up, so those who did not get approved cannot use up what there is for those who did. */
    @Test
    void approvedUsersHaveHalfOfThemToThemselves() {
        MailLimit limit = limit(41);
        for (int n = 0; n < 100; n++) {
            limit.take("eve" + n + "@example.com", false);
        }

        assertThat(limit.take("bob@example.com", false)).isNull();
        for (int n = 0; n < 21; n++) {
            assertThat(limit.take("ada" + n + "@example.com", true)).isNotNull();
        }
        assertThat(limit.take("cecilia@example.com", true)).isNull();
    }

    @Test
    void oneGivenBackDoesNotCount_andOnlyThatOne() {
        MailLimit limit = limit(8);
        MailLimit.Counted first = limit.take("ada@example.com", false);
        limit.take("ada@example.com", false);

        limit.giveBack(first);
        limit.giveBack(first);

        assertThat(limit.take("ada@example.com", false)).isNotNull();
        assertThat(limit.take("ada@example.com", false)).isNull();
    }

    /** Those that wait ask again and again. */
    @Test
    void eachLimitReachedIsLoggedOnceADay(CapturedOutput output) {
        MailLimit limit = limit(0);
        limit.take("ada@example.com", false);
        at(Duration.ofHours(23));
        limit.take("ada@example.com", false);
        assertThat(output.getOut().split("No more emails about users not approved", -1)).hasSize(2);

        at(Duration.ofDays(1));
        limit.take("ada@example.com", false);
        assertThat(output.getOut().split("No more emails about users not approved", -1)).hasSize(3);
        assertThat(output.getOut()).doesNotContain("ada@example.com");
    }

    @Test
    void noneIsSentWithALimitOfNone() {
        assertThat(limit(0).take("ada@example.com", false)).isNull();
    }
}
