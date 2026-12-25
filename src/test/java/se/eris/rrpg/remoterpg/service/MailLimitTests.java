package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import se.eris.rrpg.remoterpg.service.MailMessages.About;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** How many emails are sent within a day, to one address, and about whom. */
@ExtendWith(OutputCaptureExtension.class)
class MailLimitTests {

    private static final Instant START = Instant.parse("2026-12-25T12:00:00Z");
    private static final Instant LONG_AGO = START.minus(Duration.ofDays(30));

    private final Clock clock = mock(Clock.class);

    private MailLimit limit(int most) {
        at(Duration.ZERO);
        return new MailLimit(most, clock);
    }

    private void at(Duration sinceStart) {
        when(clock.instant()).thenReturn(START.plus(sinceStart));
    }

    /** The user of the name. */
    private static About user(String name, boolean approved, Instant since) {
        return new About(UUID.nameUUIDFromBytes(name.getBytes(StandardCharsets.UTF_8)), approved, since);
    }

    /** One about the user of the name, who is not approved but here for long, to their address. */
    private static MailLimit.@Nullable Counted take(MailLimit limit, String name) {
        return limit.take(name + "@example.com", user(name, false, LONG_AGO));
    }

    @Test
    void soManyAreAboutThoseNotApproved_untilTheOldestIsADayOld() {
        MailLimit limit = limit(4);
        assertThat(take(limit, "ada")).isNotNull();
        at(Duration.ofHours(1));
        assertThat(take(limit, "bob")).isNotNull();
        assertThat(take(limit, "cecilia")).isNull();

        at(Duration.ofDays(1).minusSeconds(1));
        assertThat(take(limit, "cecilia")).isNull();
        at(Duration.ofDays(1));
        assertThat(take(limit, "cecilia")).isNotNull();
        assertThat(take(limit, "dan")).as("the second one's hour").isNull();
    }

    /** So one address, signed up with over and over, does not use up what there is for the others. */
    @Test
    void oneAddressGetsItsShareOnly() {
        MailLimit limit = limit(100);
        for (int n = 0; n < MailLimit.MOST_TO_ONE; n++) {
            assertThat(limit.take("eve@example.com", user("eve" + n, false, START))).isNotNull();
        }

        assertThat(limit.take("eve@example.com", user("eve", false, LONG_AGO))).isNull();
        assertThat(limit.take("EVE@example.com", user("eve", false, LONG_AGO))).as("the same mailbox").isNull();
        assertThat(take(limit, "ada")).isNotNull();
    }

    /** So neither many about a few users nor users made for it keep the first one from somebody else. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void theSecondHalfIsForTheFirstAboutEachUserHereForLong(boolean approved) {
        MailLimit limit = limit(80);
        About eve = user("eve", approved, LONG_AGO);
        int sent = 0;
        for (int n = 0; n < 100; n++) {
            sent += limit.take("new" + n + "@example.com", eve) == null ? 0 : 1;
            sent += limit.take("made" + n + "@example.com",
                    user("made" + n, approved, START.minus(Duration.ofDays(1)))) == null ? 0 : 1;
        }
        assertThat(sent).isEqualTo(20);

        About ada = user("ada", approved, LONG_AGO);
        assertThat(limit.take("ada@example.com", ada)).isNotNull();
        assertThat(limit.take("ada@example.net", ada)).as("a second one").isNull();
        for (int n = 0; n < 19; n++) {
            assertThat(limit.take("bob" + n + "@example.com", user("bob" + n, approved, LONG_AGO))).isNotNull();
        }
        assertThat(limit.take("cecilia@example.com", user("cecilia", approved, LONG_AGO))).as("all are used").isNull();
        at(Duration.ofDays(1));
        assertThat(limit.take("ada@example.com", ada)).isNotNull();
    }

    /** Anybody can sign up, so those who did not get approved cannot use up what there is about those who did. */
    @Test
    void approvedUsersHaveHalfOfThemToThemselves() {
        MailLimit limit = limit(41);
        for (int n = 0; n < 100; n++) {
            take(limit, "eve" + n);
        }

        assertThat(take(limit, "bob")).isNull();
        for (int n = 0; n < 21; n++) {
            assertThat(limit.take("ada" + n + "@example.com", user("ada" + n, true, LONG_AGO))).isNotNull();
        }
        assertThat(limit.take("cecilia@example.com", user("cecilia", true, LONG_AGO))).isNull();
    }

    @Test
    void oneGivenBackDoesNotCount_andOnlyThatOne() {
        MailLimit limit = limit(8);
        MailLimit.Counted first = take(limit, "ada");
        take(limit, "ada");

        limit.giveBack(first);
        limit.giveBack(first);

        assertThat(take(limit, "ada")).isNotNull();
        assertThat(take(limit, "ada")).isNull();
    }

    /** A refusal for the moment does not keep a user waiting for a day, but only so many are tried. */
    @Test
    void aUserIsNotToldByOneThatDidNotArrive() {
        MailLimit limit = limit(80);
        for (int n = 0; n < 20; n++) {
            take(limit, "eve" + n);
        }

        for (int n = 0; n < MailLimit.MOST_TO_ONE; n++) {
            MailLimit.Counted tried = take(limit, "ada");
            assertThat(tried).isNotNull();
            limit.failed(tried);
        }

        assertThat(take(limit, "ada")).isNull();
    }

    /** Those that wait ask again and again. */
    @Test
    void eachLimitReachedIsLoggedOnceADay(CapturedOutput output) {
        MailLimit limit = limit(0);
        take(limit, "ada");
        at(Duration.ofHours(23));
        take(limit, "ada");
        assertThat(output.getOut().split("No more emails about users not approved", -1)).hasSize(2);

        at(Duration.ofDays(1));
        take(limit, "ada");
        assertThat(output.getOut().split("No more emails about users not approved", -1)).hasSize(3);
        assertThat(output.getOut()).doesNotContain("ada@example.com");
    }

    @Test
    void noneIsSentWithALimitOfNone() {
        assertThat(take(limit(0), "ada")).isNull();
        assertThat(limit(0).take("ada@example.com", user("ada", true, LONG_AGO))).isNull();
    }
}
