package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** When the admins are told on Telegram that the database is away, and that it works again: looked at every 5 s. */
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
            sent.add(chat + ": " + (text.equals(OutageNotices.AWAY) ? "away" : text));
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
        return "anna: RemoteRPG's database works again, after " + after + ". The games are saved."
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
        assertThat(sent).containsExactly("anna: away");

        pass(minutes(8), false);
        assertThat(sent).hasSize(1);

        when(campaigns.longest()).thenReturn(null);
        pass(minutes(2), false);
        assertThat(sent).containsExactly("anna: away", back("10 minutes"));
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
    void whileTelegramCannotBeReachedItIsTriedEveryMinute() {
        answers.put("anna", Sent.NOT_NOW);
        pass(minutes(4), true);
        assertThat(sent).containsExactly("anna: away", "anna: away", "anna: away");

        answers.clear();
        pass(minutes(5), true);
        assertThat(sent).hasSize(4);

        answers.put("anna", Sent.NOT_NOW);
        pass(minutes(3), false);
        answers.clear();
        pass(minutes(10), false);
        assertThat(sent.subList(4, sent.size())).containsExactly(back("9 minutes"), back("9 minutes"),
                back("9 minutes"));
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

    @Test
    void withoutAnAddressThereIsNoLink() {
        notices = notices("");
        pass(minutes(2), true);
        pass(minutes(2), false);

        assertThat(sent.getLast()).endsWith("The games are saved.");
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
