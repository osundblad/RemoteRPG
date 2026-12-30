package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.service.TelegramMessages.Sent;
import se.eris.rrpg.remoterpg.store.DatabaseWatch;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.atMost;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** When the admins are told on Telegram that the database is away, and that it works again: looked at every 5 s. */
@Tag(TestTags.SLOW)
class OutageNoticesTests {

    private static final Instant START = Instant.parse("2026-12-25T18:00:00Z");
    private static final Duration LOOK = Duration.ofSeconds(5);

    private final DatabaseWatch database = mock(DatabaseWatch.class);
    private final UnsavedCampaigns campaigns = mock(UnsavedCampaigns.class);
    private final Users users = mock(Users.class);
    private final TelegramMessages telegram = mock(TelegramMessages.class);
    private final Map<UUID, String> admins = new HashMap<>();
    /** What was sent, as chat: text; and how Telegram answers each chat. */
    private final List<String> sent = new ArrayList<>();
    private final Map<String, Sent> answers = new HashMap<>();
    private final UUID anna = UUID.randomUUID();
    private Instant now = START;
    private OutageNotices notices;

    @BeforeEach
    void anAdminWithTelegram() {
        admins.put(anna, "anna");
        when(telegram.enabled()).thenReturn(true);
        when(users.chatsForOutages()).thenAnswer(_ -> Map.copyOf(admins));
        when(telegram.sendOnce(anyString(), anyString())).thenAnswer(call -> {
            String text = call.getArgument(1);
            String chat = call.getArgument(0);
            sent.add(chat + ": " + (text.equals(OutageNotices.AWAY) ? "away"
                    : text.equals(OutageNotices.UNSAVED) ? "some unsaved" : text));
            return CompletableFuture.completedFuture(answers.getOrDefault(chat, Sent.TAKEN));
        });
        notices = notices("https://rpg.example.com/");
    }

    private OutageNotices notices(String publicUrl) {
        return new OutageNotices(database, campaigns, users, telegram, publicUrl, new Clock() {
            @Override
            public ZoneId getZone() {
                return ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(ZoneId zone) {
                return this;
            }

            @Override
            public Instant instant() {
                return now;
            }
        });
    }

    /** Lets the time pass with the database so, looking every 5 s from now on. */
    private void pass(Duration time, boolean away) {
        when(database.isAway()).thenReturn(away);
        for (Instant until = now.plus(time); now.isBefore(until); now = now.plus(LOOK)) {
            notices.look();
        }
    }

    private static Duration minutes(long minutes) {
        return Duration.ofMinutes(minutes);
    }

    private static String back(String after) {
        return "anna: RemoteRPG works and saves its games again, after " + after + "."
                + "\n\nTurn these messages on or off: https://rpg.example.com/#/admin/users";
    }

    @Test
    void oneMessageOnceItHasBeenAwayForAMinute_andOneOnceItHasWorkedForOne() {
        pass(minutes(5), false);
        pass(minutes(1), true);
        assertThat(sent).isEmpty();

        pass(minutes(13), true);
        assertThat(sent).containsExactly("anna: away");

        pass(minutes(1), false);
        assertThat(sent).hasSize(1);
        pass(minutes(90), false);
        assertThat(sent).containsExactly("anna: away", back("14 minutes"));
    }

    @Test
    void aShortOutageTellsNobody() {
        pass(Duration.ofSeconds(55), true);
        pass(minutes(10), false);

        assertThat(sent).isEmpty();
    }

    @Test
    void aCampaignThatIsNotSavedIsToldAtOnce_andIsNotOverUntilItIsSaved() {
        when(campaigns.longest()).thenReturn(START.minus(minutes(2)));
        pass(LOOK, false);
        assertThat(sent).containsExactly("anna: some unsaved");

        pass(minutes(8), false);
        assertThat(sent).hasSize(1);

        when(campaigns.longest()).thenReturn(null);
        pass(minutes(2), false);
        assertThat(sent).containsExactly("anna: some unsaved", back("10 minutes"));
    }

    @Test
    void aDatabaseThatComesAndGoesIsOneOutage() {
        pass(minutes(2), true);
        for (int i = 0; i < 10; i++) {
            pass(Duration.ofSeconds(50), false);
            pass(minutes(2), true);
        }
        assertThat(sent).containsExactly("anna: away");

        pass(minutes(2), false);
        assertThat(sent).hasSize(2);
    }

    @Test
    void theNextOutageIsToldAnew() {
        pass(minutes(3), true);
        pass(minutes(3), false);
        pass(minutes(3), true);
        pass(minutes(3), false);

        assertThat(sent).containsExactly("anna: away", back("3 minutes"), "anna: away", back("3 minutes"));
    }

    @Test
    void whileTelegramCannotBeReachedItIsTriedAgain_lessAndLessOften() {
        answers.put("anna", Sent.NOT_NOW);
        pass(minutes(5), true);
        assertThat(sent).as("after 1, 2 and 3 minutes").containsExactly("anna: away", "anna: away", "anna: away");

        pass(minutes(4 * 60), true);
        assertThat(sent).as("then at most every quarter").hasSizeBetween(17, 22);

        answers.clear();
        pass(minutes(16), true);
        int tried = sent.size();
        pass(minutes(60), true);
        assertThat(sent).as("once it has arrived").hasSize(tried);

        answers.put("anna", Sent.NOT_NOW);
        pass(minutes(3), false);
        assertThat(sent.subList(tried, sent.size())).hasSize(2);
        answers.clear();
        pass(minutes(60), false);
        assertThat(sent.subList(tried, sent.size())).hasSize(3).allMatch(text -> text.contains("works and saves"));
    }

    @Test
    void aDatabaseThatIsHardlyEverThereIsTold() {
        for (int i = 0; i < 3; i++) {
            pass(Duration.ofSeconds(55), true);
            pass(LOOK, false);
        }
        assertThat(sent).containsExactly("anna: away");
    }

    @Test
    void whoMayHaveBeenToldIsToldTheEnd() {
        answers.put("anna", Sent.NO_ANSWER);
        pass(Duration.ofSeconds(90), true);
        answers.clear();
        pass(minutes(2), false);

        assertThat(sent).hasSize(2).first().isEqualTo("anna: away");
        assertThat(sent.getLast()).contains("works and saves its games again");
    }

    /** Away for two minutes in every five, all night: soon that is one outage, not a pair of messages each time. */
    @Test
    void aDatabaseThatComesAndGoesAllNightIsToldAFewTimesOnly() {
        for (int i = 0; i < 100; i++) {
            pass(minutes(2), true);
            pass(minutes(3), false);
        }
        assertThat(sent).hasSize(5);

        pass(minutes(40), false);
        assertThat(sent).as("over in the end").hasSize(6);

        pass(minutes(4 * 60), false);
        pass(minutes(2), true);
        pass(minutes(2), false);
        assertThat(sent).as("later, as the first").hasSize(8);
    }

    /** Whoever looked after half an hour that worked takes the outage to be over. */
    @Test
    void aLongOutageAfterAnEveningOfShortOnesIsToldAnew() {
        aBadEvening();
        pass(minutes(31), false);
        int before = sent.size();

        pass(minutes(180), true);
        assertThat(sent.subList(before, sent.size())).containsExactly("anna: away");

        pass(minutes(40), false);
        assertThat(sent.subList(before, sent.size())).containsExactly("anna: away", back("3 hours"));
    }

    @Test
    void daysOfHiccupsSendNothing_butTheLongOutageAfterThemIsTold() {
        aBadEvening();
        int before = sent.size();
        for (int i = 0; i < 96; i++) {
            pass(minutes(30), false);
            pass(LOOK, true);
        }
        pass(minutes(30), false);
        assertThat(sent).hasSize(before);

        pass(minutes(600), true);
        assertThat(sent.subList(before, sent.size())).containsExactly("anna: away");
    }

    /** All worked for half an hour, and then for a minute now and then: the outage before was taken to be over. */
    @Test
    void aLongOutageThatComesAndGoesAfterAQuietHalfHourIsToldAnewOnce() {
        aBadEvening();
        pass(minutes(31), false);
        int before = sent.size();
        for (int i = 0; i < 40; i++) {
            pass(minutes(14), true);
            pass(Duration.ofSeconds(65), false);
        }
        assertThat(sent.subList(before, sent.size())).containsExactly("anna: away");
    }

    @Test
    void hiccupsAMinuteOrTwoApartAfterAQuietHalfHourSendNothing() {
        aBadEvening();
        pass(minutes(31), false);
        int before = sent.size();
        for (int i = 0; i < 8; i++) {
            pass(LOOK, true);
            pass(minutes(20), false);
            pass(LOOK, true);
            pass(minutes(2), false);
        }
        assertThat(sent).hasSize(before);
    }

    @Test
    void aHiccupAfterItWasToldAnewThatSomeAreNotSavedDoesNotSayThatTheDatabaseIsAway() {
        aBadEvening();
        pass(minutes(31), false);
        int before = sent.size();
        when(campaigns.longest()).thenReturn(now);
        pass(minutes(60), false);
        assertThat(sent.subList(before, sent.size())).containsExactly("anna: some unsaved");

        pass(LOOK, true);
        pass(minutes(5), false);
        assertThat(sent).hasSize(before + 1);

        pass(minutes(2), true);
        assertThat(sent).hasSize(before + 2).last().isEqualTo("anna: away");
    }

    /** The look that would have ended the hiccup finds the database away. */
    @Test
    void anOutageRightAfterAHiccupNobodyWasToldOfIsToldOnce() {
        pass(LOOK, true);
        pass(minutes(1), false);
        pass(minutes(180), true);
        assertThat(sent).containsExactly("anna: away");

        pass(minutes(2), false);
        assertThat(sent).hasSize(2).last().isEqualTo(back("3 hours"));
    }

    /** Six outages, each told and over, and a seventh that is told: from now on it is over after 32 minutes. */
    private void aBadEvening() {
        for (int i = 0; i < 6; i++) {
            pass(minutes(2), true);
            pass(minutes(33), false);
        }
        pass(minutes(2), true);
        assertThat(sent).hasSize(13);
    }

    @Test
    void thatTheDatabaseIsAwayIsToldAfterOnlySomeCampaignsWereNotSaved() {
        when(campaigns.longest()).thenReturn(START.minus(minutes(2)));
        pass(minutes(5), false);
        answers.put("anna", Sent.REFUSED); // told of the first, which is enough to be told of the end
        pass(minutes(120), true);
        assertThat(sent).containsExactly("anna: some unsaved", "anna: away");

        when(campaigns.longest()).thenReturn(null);
        answers.clear();
        pass(minutes(2), false);
        assertThat(sent).hasSize(3).last().isEqualTo(back("2 hours and 7 minutes"));
    }

    @Test
    void aDatabaseAwayAtEveryOtherLookIsTold() {
        for (int i = 0; i < 24; i++) {
            pass(LOOK, true);
            pass(LOOK, false);
        }
        assertThat(sent).containsExactly("anna: away");
    }

    @Test
    void whoWasNotToldOfItIsNotToldThatItIsOver_norAskedAgainWhenTelegramRefuses() {
        admins.put(UUID.randomUUID(), "blocked the bot");
        answers.put("blocked the bot", Sent.REFUSED);

        pass(minutes(5), true);
        pass(minutes(5), false);

        assertThat(sent).containsExactlyInAnyOrder("anna: away", "blocked the bot: away", back("5 minutes"));
    }

    @Test
    void whoIsNoAdminOrWantsNoneByTheTimeItIsSentIsNotTold() {
        pass(minutes(5), true);
        admins.clear();
        pass(minutes(5), false);

        assertThat(sent).containsExactly("anna: away");
    }

    /** The message that the one before is over, not sent yet, would be read as if this one were. */
    @Test
    void anOutageThatBeginsBeforeTheLastWasToldOverIsNotToldOverForIt() {
        pass(minutes(2), true);
        answers.put("anna", Sent.NOT_NOW);
        pass(Duration.ofSeconds(65), false);
        answers.clear();
        pass(Duration.ofSeconds(50), true);
        pass(minutes(5), true);

        assertThat(sent).containsExactly("anna: away", back("2 minutes"), "anna: away");
    }

    @Test
    void itIsNotTriedForGoodToTellThatItIsOver() {
        pass(minutes(2), true);
        answers.put("anna", Sent.NOT_NOW);
        pass(minutes(180), false);
        int tried = sent.size();
        pass(minutes(60), false);

        assertThat(tried).isLessThan(70);
        assertThat(sent).hasSize(tried);
    }

    /** The users are kept in memory, but may be under change just as the database goes away. */
    @Test
    void whenTheAdminsCannotBeReadThoseReadBeforeAreTold() {
        pass(minutes(2), false);
        when(users.chatsForOutages()).thenThrow(new IllegalStateException("the database is away"));

        pass(minutes(2), true);

        assertThat(sent).containsExactly("anna: away");
    }

    /** A user changed just before has the database asked, which may never answer. */
    @Test
    @Timeout(30)
    void whenReadingTheAdminsHangsThoseReadBeforeAreTold_andNoOtherReadIsBegun() throws InterruptedException {
        pass(minutes(2), false);
        clearInvocations(users);
        CountDownLatch answers = new CountDownLatch(1);
        when(users.chatsForOutages()).thenAnswer(_ -> {
            answers.await();
            return Map.of(UUID.randomUUID(), "read long ago");
        });
        this.answers.put("anna", Sent.NOT_NOW);
        try {
            pass(minutes(4), true);
            assertThat(sent).hasSize(3).containsOnly("anna: away");
            verify(users, atMost(2)).chatsForOutages(); // one of them by when() above
        } finally {
            answers.countDown();
        }
    }

    /** Who became an admin since is told once the database answers, though the read begun before never does. */
    @Test
    @Timeout(30)
    void aReadOfTheAdminsThatHangsForGoodIsGivenUp() throws InterruptedException {
        CountDownLatch never = new CountDownLatch(1);
        CountDownLatch interrupted = new CountDownLatch(1);
        doAnswer(_ -> {
            try {
                never.await();
            } catch (InterruptedException e) {
                interrupted.countDown();
            }
            return Map.of();
        }).doAnswer(_ -> Map.copyOf(admins)).when(users).chatsForOutages();

        pass(minutes(14), true);
        assertThat(sent).isEmpty();

        pass(minutes(20), true);
        assertThat(sent).containsExactly("anna: away");
        assertThat(interrupted.await(10, TimeUnit.SECONDS)).as("the thread is let go of").isTrue();
    }

    @Test
    void withoutAnAddressThereIsNoLink() {
        notices = notices("");
        pass(minutes(2), true);
        pass(minutes(2), false);

        assertThat(sent.getLast()).endsWith("again, after 2 minutes.");
    }

    @Test
    void withoutABotNothingIsLookedAt() {
        when(telegram.enabled()).thenReturn(false);
        pass(minutes(5), true);

        assertThat(sent).isEmpty();
        verify(users, never()).chatsForOutages();
    }

    @ParameterizedTest
    @CsvSource({"40, 1 minute", "60, 1 minute", "89, 1 minute", "90, 2 minutes", "7140, 119 minutes", "7200, 2 hours",
            "7260, 2 hours and 1 minute", "10920, 3 hours and 2 minutes"})
    void theTimeIsSaidAsPeopleSayIt(long seconds, String words) {
        assertThat(OutageNotices.words(Duration.ofSeconds(seconds))).isEqualTo(words);
    }
}
