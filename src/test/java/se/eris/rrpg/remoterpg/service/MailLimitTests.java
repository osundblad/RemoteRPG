package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import se.eris.rrpg.remoterpg.service.MailMessages.About;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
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
        return new About(UUID.nameUUIDFromBytes(name.getBytes(StandardCharsets.UTF_8)), approved, since, true, true,
                false);
    }

    /** One about the user of the name, who is not approved but here for long, to their address. */
    private static boolean take(MailLimit limit, String name) {
        return take(limit, name + "@example.com", user(name, false, LONG_AGO));
    }

    private static boolean take(MailLimit limit, String address, About about) {
        return limit.take(new MailLimit.Email(address, about));
    }

    @Test
    void soManyAreAboutThoseNotApproved_untilTheOldestIsADayOld() {
        MailLimit limit = limit(4);
        assertThat(take(limit, "ada")).isTrue();
        at(Duration.ofHours(1));
        assertThat(take(limit, "bob")).isTrue();
        assertThat(take(limit, "cecilia")).isFalse();

        at(Duration.ofDays(1).minusSeconds(1));
        assertThat(take(limit, "cecilia")).isFalse();
        at(Duration.ofDays(1));
        assertThat(take(limit, "cecilia")).isTrue();
        assertThat(take(limit, "dan")).as("the second one's hour").isFalse();
    }

    /** So one address, signed up with over and over, does not use up what there is for the others. */
    @Test
    void oneAddressGetsItsShareOnly() {
        MailLimit limit = limit(100);
        for (int n = 0; n < MailLimit.MOST_TO_ONE; n++) {
            assertThat(take(limit, "eve@example.com", user("eve" + n, false, START))).isTrue();
        }

        assertThat(take(limit, "eve@example.com", user("eve", false, LONG_AGO))).isFalse();
        assertThat(take(limit, "EVE@example.com", user("eve", false, LONG_AGO))).as("the same mailbox").isFalse();
        assertThat(take(limit, "ada")).isTrue();
    }

    /** So neither many about a few users nor users made for it keep it from the others. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void theSecondHalfIsForAFewAboutEachUserHereForLong(boolean approved) {
        MailLimit limit = limit(160);
        About eve = user("eve", approved, LONG_AGO);
        int sent = 0;
        for (int n = 0; n < 100; n++) {
            sent += take(limit, "made" + n + "@example.com",
                    user("made" + n, approved, START.minus(MailLimit.HERE_FOR_LONG))) ? 1 : 0;
            sent += take(limit, "new" + n + "@example.com", eve) ? 1 : 0;
        }
        assertThat(sent).as("the first half, and three about the one here for long").isEqualTo(43);

        for (int user = 0; user < 6; user++) {
            sent += sentAbout(limit, user("bob" + user, approved, LONG_AGO));
        }
        assertThat(sent).as("three about each").isEqualTo(61);
        for (int user = 0; user < 30; user++) {
            sent += sentAbout(limit, user("dan" + user, approved, LONG_AGO));
        }
        assertThat(sent).as("until the share is used up").isEqualTo(80);
        assertThat(take(limit, "ada@example.com", user("ada", approved, LONG_AGO))).as("all used").isFalse();
        at(Duration.ofDays(1));
        assertThat(take(limit, "ada@example.com", user("ada", approved, LONG_AGO))).isTrue();
    }

    /** How many of ten emails about the user, each to an address of its own, may be sent. */
    private static int sentAbout(MailLimit limit, About about) {
        int sent = 0;
        for (int n = 0; n < 10; n++) {
            sent += take(limit, about.userId() + "." + n + "@example.com", about) ? 1 : 0;
        }
        return sent;
    }

    /** So one user cannot use up what there is for all, not even the first half. */
    @Test
    void oneUserHasTheirMostInTheFirstHalfToo() {
        MailLimit limit = limit(200);
        About eve = user("eve", true, LONG_AGO);

        assertThat(sentAbout(limit, eve) + sentAbout(limit, eve)).isEqualTo(10);
        assertThat(sentAbout(limit, user("new", true, START))).isEqualTo(10);
    }

    /** So whoever removes ways first does not keep the user from being told of the one they add. */
    @ParameterizedTest
    @CsvSource({"200, 9", "0, 2"})
    void onePlaceIsLeftForTheNewsOfAWayThatWasAdded(int free, int others) {
        MailLimit limit = limit(free == 0 ? 80 : free);
        if (free == 0) {
            assertThat(sentAbout(limit, user("eve", false, START)) + sentAbout(limit, user("bob", false, START)))
                    .as("the first half").isEqualTo(20);
        }
        About added = user("ada", false, LONG_AGO);

        assertThat(sentAbout(limit, new About(added.userId(), false, LONG_AGO, false, true, false))).isEqualTo(others);
        assertThat(sentAbout(limit, added)).isEqualTo(1);
    }

    /** Whoever added ways of their own cannot use up the places with emails to these. */
    @Test
    void someOfAUsersPlacesAreForTheAddressOfTheirOldestWay() {
        MailLimit limit = limit(200);
        About oldest = user("ada", true, LONG_AGO);
        About later = new About(oldest.userId(), true, LONG_AGO, true, false, false);

        assertThat(sentAbout(limit, later)).isEqualTo(6);
        assertThat(sentAbout(limit, oldest)).isEqualTo(10);
    }

    /** Past the others, and only there: in the second half there are three about a user, whatever they tell. */
    @Test
    void aFewMoreTellWhoeverHadAWayThatItIsGone() {
        MailLimit limit = limit(80);
        UUID ada = user("ada", true, LONG_AGO).userId();
        About later = new About(ada, true, LONG_AGO, false, false, false);
        About gone = new About(ada, true, LONG_AGO, false, false, true);
        assertThat(sentAbout(limit, later)).isEqualTo(6);
        assertThat(sentAbout(limit, gone)).isEqualTo(5);
        assertThat(sentAbout(limit, user("eve", true, START))).as("the rest of the first half").isEqualTo(9);

        assertThat(sentAbout(limit, gone)).isEqualTo(2);
    }

    /** What docs/configuration.md says of how many it takes. */
    @ParameterizedTest
    @CsvSource({"false, 4", "true, 3"})
    void aFirstHalfIsUsedUpByAFewUsers(boolean withWaysOfBefore, int users) {
        MailLimit limit = limit(200);
        int needed = 0;
        while (take(limit, "probe@example.com", user("probe" + needed, true, START))) {
            limit = limit(200);
            needed++;
            for (int user = 0; user < needed; user++) {
                UUID eve = UUID.randomUUID();
                sentAbout(limit, new About(eve, true, START, true, true, false));
                sentAbout(limit, new About(eve, true, START, true, false, false));
                sentAbout(limit, new About(eve, true, START, false, false, withWaysOfBefore));
            }
        }

        assertThat(needed).isEqualTo(users);
    }

    /** Not at the one of their oldest way only, which may be the one somebody else reads. */
    @Test
    void aUserIsToldAtTwoAddresses_andOfAWayAddedAfterThat_untilTheShareIsUsedUp() {
        MailLimit limit = limit(80);
        int sent = sentAbout(limit, user("eve", false, START)) + sentAbout(limit, user("new", false, START));
        for (int user = 0; user < 5; user++) {
            sent += sentAbout(limit, user("bob" + user, false, LONG_AGO));
        }
        assertThat(sent).as("of the forty").isEqualTo(35);
        About added = user("ada", false, LONG_AGO);
        About removed = new About(added.userId(), false, LONG_AGO, false, true, false);

        assertThat(take(limit, "first@example.com", removed)).isTrue();
        assertThat(take(limit, "second@example.com", removed)).isTrue();
        assertThat(take(limit, "third@example.com", removed)).isFalse();
        assertThat(take(limit, "first@example.com", added)).isTrue();
    }

    /** So a user told of changes of their own is told of somebody else's too. */
    @Test
    void theEmailsOfTheFirstHalfDoNotCountInTheSecond() {
        MailLimit limit = limit(80);
        assertThat(sentAbout(limit, user("ada", false, LONG_AGO))).isEqualTo(10);
        assertThat(sentAbout(limit, user("eve", false, START))).isEqualTo(10);

        assertThat(sentAbout(limit, user("eve", false, START))).as("half is used").isZero();
        assertThat(take(limit, "ada")).isTrue();
    }

    /**
     * News that a way is gone has its place for a day from when it was first to be sent: neither one that is tried
     * again for longer, as the mail server refuses it, nor one that got its place late takes that of a later one.
     */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void newsThatAWayIsGoneHasItsPlaceForADay_howeverLateItIsTriedAgain(boolean refused) {
        MailLimit limit = limit(200);
        UUID ada = UUID.randomUUID();
        About later = new About(ada, true, LONG_AGO, false, false, false);
        About gone = new About(ada, true, LONG_AGO, false, false, true);
        List<String> addresses = List.of("one@example.com", "two@example.com", "three@example.com");
        List<MailLimit.Email> before = addresses.stream().map(to -> new MailLimit.Email(to, gone)).toList();
        if (refused) {
            sentAbout(limit, later);
        } else {
            for (int n = 0; n < MailLimit.MOST_TO_ONE; n++) {
                About other = user("other" + n, false, LONG_AGO);
                addresses.forEach(to -> take(limit, to, other)); // so they get no more today
            }
        }
        assertThat(before.stream().map(limit::take)).as("when first to be sent").containsOnly(refused);
        at(Duration.ofHours(24).plusMinutes(5));
        sentAbout(limit, later);
        assertThat(before.stream().map(limit::take)).as("tried again").containsOnly(true);

        assertThat(sentAbout(limit, gone)).isEqualTo(MailLimit.MOST_GONE);
    }

    /** Anybody can sign up, so those who did not get approved cannot use up what there is about those who did. */
    @Test
    void approvedUsersHaveHalfOfThemToThemselves() {
        MailLimit limit = limit(41);
        for (int n = 0; n < 100; n++) {
            take(limit, "eve" + n);
        }

        assertThat(take(limit, "bob")).isFalse();
        for (int n = 0; n < 21; n++) {
            assertThat(take(limit, "ada" + n + "@example.com", user("ada" + n, true, LONG_AGO))).isTrue();
        }
        assertThat(take(limit, "cecilia@example.com", user("cecilia", true, LONG_AGO))).isFalse();
    }

    @Test
    void oneGivenBackDoesNotCount_andOnlyThatOne() {
        MailLimit limit = limit(4);
        MailLimit.Email first = new MailLimit.Email("ada@example.com", user("ada", false, LONG_AGO));
        limit.take(first);
        take(limit, "ada");

        limit.giveBack(first);
        limit.giveBack(first);

        assertThat(take(limit, "ada")).isTrue();
        assertThat(take(limit, "ada")).isFalse();
    }

    /** It may count at the mail server, which had it before. */
    @Test
    void oneThatReachedTheServerIsNotGivenBack() {
        MailLimit limit = limit(2);
        MailLimit.Email email = new MailLimit.Email("ada@example.com", user("ada", false, LONG_AGO));
        limit.take(email);
        limit.reached(email);
        limit.take(email);

        limit.giveBack(email);

        assertThat(take(limit, "bob")).isFalse();
    }

    /** So one the mail server refuses again and again neither uses up the day's nor keeps itself from being tried. */
    @Test
    void oneTriedAgainCountsOnce_forADayFromItsLastAttempt() {
        MailLimit limit = limit(4);
        MailLimit.Email refused = new MailLimit.Email("ada@example.com", user("ada", false, START));
        for (int hours = 0; hours < 20; hours++) {
            at(Duration.ofHours(hours));
            assertThat(limit.take(refused)).isTrue();
        }
        assertThat(take(limit, "bob")).isTrue();
        assertThat(limit.take(refused)).as("also when all are used").isTrue();

        at(Duration.ofHours(42));
        assertThat(take(limit, "cecilia")).isFalse();
        at(Duration.ofHours(43));
        assertThat(take(limit, "cecilia")).isTrue();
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
        assertThat(take(limit(0), "ada")).isFalse();
        assertThat(take(limit(0), "ada@example.com", user("ada", true, LONG_AGO))).isFalse();
    }
}
