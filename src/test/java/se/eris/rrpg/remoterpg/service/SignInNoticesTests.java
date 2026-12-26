package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.function.BooleanSupplier;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** What a user is told, where and when, as a way to sign in is added to their account or removed. */
class SignInNoticesTests {

    private static final String CHAT = "4711";
    private static final String LINK = "https://rpg.example.com/#/ways";

    private final TelegramMessages telegram = mock(TelegramMessages.class);
    private final MailMessages mail = mock(MailMessages.class);
    private final TurnedClock clock = new TurnedClock();
    private final SignInNotices notices = new SignInNotices(telegram, mail, "https://rpg.example.com/", clock);

    private final UUID user = UUID.randomUUID();
    private final UserIdentity google = way(SignInProvider.GOOGLE, "g", "ada@example.com", true);
    private final UserIdentity chat = way(SignInProvider.TELEGRAM, CHAT, null, false);
    private final UserIdentity discord = way(SignInProvider.DISCORD, "d", "eve@example.com", true);

    private MailMessages.About about() {
        return about(false, false);
    }

    private MailMessages.About about(boolean added, boolean toOldest) {
        return new MailMessages.About(user, true, Instant.EPOCH, added, toOldest, false);
    }

    /** A clock that stands still until it is turned. */
    private static final class TurnedClock extends Clock {
        private Instant now = Instant.parse("2026-12-25T12:00:00Z");

        void turn(Duration by) {
            now = now.plus(by);
        }

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }
    }

    @BeforeEach
    void bothAreSetUp() {
        when(telegram.enabled()).thenReturn(true);
        when(mail.enabled()).thenReturn(true);
    }

    private UserIdentity way(SignInProvider provider, String subject, String email, boolean verified) {
        UserIdentity way = new UserIdentity(user, provider, subject);
        way.setEmail(email);
        way.setEmailVerified(verified);
        way.setName("Name of " + subject);
        return way;
    }

    /** The one email sent to the address. */
    private String mailedTo(String address) {
        ArgumentCaptor<String> text = ArgumentCaptor.forClass(String.class);
        verify(mail).send(eq(address), eq(SignInNotices.SUBJECT), text.capture(), any(), any());
        return text.getValue();
    }

    private String sentToChat() {
        ArgumentCaptor<String> text = ArgumentCaptor.forClass(String.class);
        verify(telegram).send(eq(CHAT), text.capture(), any());
        return text.getValue();
    }

    @Test
    void oneAddedIsToldWhereTheUserReadBefore_withoutWhatItsOwnerCallsThemselves() {
        notices.changed(SignInWayChanged.added(discord, List.of(google, chat), about()));

        assertThat(sentToChat()).startsWith("Discord can now sign in to your RemoteRPG account.").contains(LINK)
                .doesNotContain("eve@", "Name of").isEqualTo(mailedTo("ada@example.com"));
        verify(mail, never()).send(eq("eve@example.com"), anyString(), anyString(), any(), any());
    }

    @Test
    void anotherOfTheSameProviderIsToldApart() {
        UserIdentity second = way(SignInProvider.TELEGRAM, "99", null, false);

        notices.changed(SignInWayChanged.added(second, List.of(chat), about()));

        assertThat(sentToChat()).startsWith("Another Telegram account can now sign in");
    }

    /** An address the provider has not verified may be anybody's, and one shared by two ways is written to once. */
    @Test
    void emailsGoToVerifiedAddressesOnly_onceEach() {
        UserIdentity unverified = way(SignInProvider.DISCORD, "u", "unverified@example.com", false);
        UserIdentity sameAddress = way(SignInProvider.DISCORD, "s", "ada@example.com", true);

        notices.changed(SignInWayChanged.added(chat, List.of(google, unverified, sameAddress), about()));

        mailedTo("ada@example.com");
        verify(mail, times(1)).send(any(), any(), any(), any(), any());
        verify(telegram, never()).send(any(), any(), any());
    }

    @Test
    void theOldestWaysAreTold_howeverManyThereAre() {
        List<UserIdentity> many = IntStream.range(0, 30)
                .mapToObj(n -> way(SignInProvider.GOOGLE, "g" + n, "ada" + n + "@example.com", true)).toList();

        notices.changed(SignInWayChanged.added(discord, many, about()));

        mailedTo("ada0@example.com");
        verify(mail, times(SignInWayChanged.MOST_CONTACTS)).send(any(), any(), any(), any(), any());
    }

    @Test
    void oneRemovedIsToldTheUser_andWhoeverHasItOnlyThatItIsNoWayInAnyMore() {
        notices.changed(SignInWayChanged.removed(chat, List.of(google, discord), false, false, about()));

        assertThat(mailedTo("ada@example.com"))
                .startsWith("Telegram can no longer sign in to your RemoteRPG account.")
                .contains("Sign in with Google or Discord, and remove what is not yours here: " + LINK)
                .contains("a new, empty account");
        assertThat(sentToChat()).startsWith("This Telegram account can no longer sign in to the RemoteRPG account")
                .doesNotContain("your RemoteRPG account", LINK);
    }

    @Test
    void oneRemovedWhoseEmailAnotherHasIsToldThereAsToTheUser() {
        UserIdentity sameAddress = way(SignInProvider.DISCORD, "s", "ada@example.com", true);

        notices.changed(SignInWayChanged.removed(sameAddress, List.of(google), false, true, about()));

        assertThat(mailedTo("ada@example.com")).startsWith("Discord can no longer sign in to your RemoteRPG account.")
                .doesNotContain("empty account");
    }

    @Test
    void oneRemovedByAnAdminIsSaidToBe() {
        notices.changed(SignInWayChanged.removed(google, List.of(chat), true, false, about()));

        assertThat(sentToChat()).startsWith("An admin removed Google from your RemoteRPG account.")
                .contains("sign in with Telegram", "If you did not ask for this");
        assertThat(mailedTo("ada@example.com")).startsWith("The Google account with this email address can no longer");
    }

    @Test
    void changesSoonAfterTheFirstAreToldTogether() {
        notices.changed(SignInWayChanged.added(discord, List.of(chat), about()));
        clearInvocations(telegram);

        notices.changed(SignInWayChanged.added(google, List.of(chat, discord), about()));
        notices.changed(SignInWayChanged.removed(discord, List.of(chat, google), false, false, about()));
        clock.turn(SignInNotices.GAP.minusSeconds(1));
        notices.tellWaiting();
        verify(telegram, never()).send(any(), any(), any());
        clock.turn(Duration.ofSeconds(1));
        notices.tellWaiting();

        assertThat(sentToChat()).contains("- Google was added\n- Discord was removed\n"
                + "Now it is signed in to with: Telegram, Google.\n", LINK);
        assertThat(mailedTo("eve@example.com")).as("the one removed, with what came before it")
                .startsWith("Google can now sign in to your RemoteRPG account.")
                .contains("Since then: The Discord account with this email address can no longer");
        assertThat(mailedTo("ada@example.com")).as("the one added in between")
                .startsWith("Discord can no longer sign in");
    }

    /** One swapped for another of the same provider does not read as if nothing were left of it. */
    @Test
    void severalChangesEndWithWhatTheyComeTo() {
        UserIdentity second = way(SignInProvider.DISCORD, "d2", null, false);
        UserIdentity third = way(SignInProvider.DISCORD, "d3", null, false);
        notices.changed(SignInWayChanged.added(discord, List.of(chat), about()));
        clearInvocations(telegram);

        notices.changed(SignInWayChanged.added(second, List.of(chat, discord), about()));
        notices.changed(SignInWayChanged.added(third, List.of(chat, discord, second), about()));
        notices.changed(SignInWayChanged.removed(discord, List.of(chat, second, third), false, false, about()));
        clock.turn(SignInNotices.GAP);
        notices.tellWaiting();

        assertThat(sentToChat()).contains("Now it is signed in to with: Telegram, 2 Discord accounts.");
    }

    /** Whoever adds and removes many to hide one only makes the messages fewer: each change is in one all the same. */
    @Test
    void manyChangesAreToldInFewMessages_butAllOfThem() {
        for (int change = 0; change < 2000; change++) {
            notices.changed(SignInWayChanged.added(discord, List.of(chat), about()));
            notices.tellWaiting();
        }
        for (int minute = 0; minute < 24 * 60; minute++) {
            notices.changed(SignInWayChanged.added(discord, List.of(chat), about()));
            clock.turn(Duration.ofMinutes(1));
            notices.tellWaiting();
        }
        clock.turn(SignInNotices.LONG_GAP);
        notices.tellWaiting();

        ArgumentCaptor<String> texts = ArgumentCaptor.forClass(String.class);
        verify(telegram, atLeast(1)).send(eq(CHAT), texts.capture(), any());
        long told = texts.getAllValues().stream().mapToLong(text -> text.startsWith("Discord can now") ? 1
                : text.lines().filter("- Discord was added"::equals).count()).sum();
        assertThat(told).isEqualTo(2000 + 24 * 60);
        assertThat(texts.getAllValues()).hasSizeLessThan(SignInNotices.OFTEN + 26);
    }

    @Test
    void aDeletedAccountIsToldOfNothingMore() {
        notices.changed(SignInWayChanged.added(discord, List.of(chat), about()));
        notices.changed(SignInWayChanged.added(google, List.of(chat), about()));

        notices.accountDeleted(new Users.AccountDeleted(user));
        clock.turn(SignInNotices.GAP);
        notices.tellWaiting();

        verify(telegram, times(1)).send(any(), any(), any());
    }

    /** How many are sent goes by the user an email is about ({@link MailLimit}). */
    @Test
    void anEmailSaysWhomItIsAbout() {
        notices.changed(SignInWayChanged.added(discord, List.of(google), about()));

        verify(mail).send(eq("ada@example.com"), anyString(), anyString(), eq(about(false, true)), any());
    }

    /** The news of a way that was added has a place kept for it, whatever else the message tells. */
    @Test
    void anEmailThatTellsOfAWayAddedToo_saysSo() {
        MailMessages.About added = about(true, false);
        notices.changed(SignInWayChanged.removed(discord, List.of(google), false, false, about()));
        notices.changed(SignInWayChanged.added(discord, List.of(google), added));
        notices.changed(SignInWayChanged.removed(discord, List.of(google), false, false, about()));

        clock.turn(SignInNotices.GAP);
        notices.tellWaiting();

        verify(mail).send(eq("ada@example.com"), anyString(), anyString(), eq(about(true, true)), any());
    }

    /** Where the one removed is read nothing is told of the one added, so that email does not take its place. */
    @Test
    void onlyTheEmailThatTellsOfAWayAdded_saysSo() {
        MailMessages.About added = about(true, false);
        notices.changed(SignInWayChanged.added(chat, List.of(google), added));
        clearInvocations(mail);
        notices.changed(SignInWayChanged.removed(discord, List.of(google, chat), false, false, about()));
        notices.changed(SignInWayChanged.added(way(SignInProvider.TELEGRAM, "99", null, false),
                List.of(google, chat), added));

        clock.turn(SignInNotices.GAP);
        notices.tellWaiting();

        verify(mail).send(eq("ada@example.com"), anyString(), anyString(), eq(about(true, true)), any());
        verify(mail).send(eq("eve@example.com"), anyString(), anyString(), eq(about()), any());
    }

    /** As many emails about the user as the day's limit lets through, by the addresses they go to. */
    private List<String> mailedWithin(MailLimit limit) {
        List<String> mailed = new ArrayList<>();
        when(mail.send(any(), any(), any(), any(), any())).thenAnswer(call -> {
            if (limit.take(new MailLimit.Email(call.getArgument(0), call.getArgument(3)))) {
                mailed.add(call.getArgument(0));
            }
            return CompletableFuture.completedFuture(null);
        });
        return mailed;
    }

    /** The way with the address, added so many days after the user's first. */
    private UserIdentity addedLater(String address, int days) {
        UserIdentity way = way(SignInProvider.DISCORD, address, address, true);
        way.setCreatedAt(google.getCreatedAt().plus(Duration.ofDays(days)));
        return way;
    }

    /** Whoever added ways of their own before does not have the places there are for the news that one is gone. */
    @Test
    void theOneOfTheOldestWayIsToldFirst_alsoWhenThatIsTheOneRemoved() {
        MailLimit limit = new MailLimit(80, clock);
        MailMessages.About made = new MailMessages.About(UUID.randomUUID(), true, Instant.EPOCH, true, true,
                false);
        MailMessages.About too = new MailMessages.About(UUID.randomUUID(), true, Instant.EPOCH, true, true,
                false);
        for (int n = 0; n < 20; n++) {
            assertThat(limit.take(new MailLimit.Email(n + "@example.com", n % 2 == 0 ? made : too))).isTrue();
        }
        List<String> mailed = mailedWithin(limit);
        List<UserIdentity> later = List.of(addedLater("b@example.com", 1), addedLater("c@example.com", 2),
                addedLater("d@example.com", 3));

        notices.changed(SignInWayChanged.removed(google, later, false, false, about()));

        assertThat(mailed).containsExactly("ada@example.com", "b@example.com");
    }

    /** Another of the user's ways has the same address, and was added after those of somebody else. */
    @Test
    void theOneOfTheOldestWayIsToldFirst_alsoWhenALaterWayHasItToo() {
        List<String> mailed = mailedWithin(new MailLimit(200, clock));

        notices.changed(SignInWayChanged.removed(google, List.of(addedLater("b@example.com", 1),
                addedLater("c@example.com", 2), addedLater("ada@example.com", 60)), false, false, about()));

        assertThat(mailed).containsExactly("ada@example.com", "b@example.com", "c@example.com");
    }

    /** Both ways with an address are removed and told of in one message: each is called what it is. */
    @Test
    void theLastWayWithAnAddressIsNamedAsTheOneGone() {
        UserIdentity others = addedLater("b@example.com", 1);
        UserIdentity second = addedLater("ada@example.com", 60);
        notices.changed(SignInWayChanged.added(chat, List.of(others), about()));

        notices.changed(SignInWayChanged.removed(google, List.of(others, second), false, false, about()));
        notices.changed(SignInWayChanged.removed(second, List.of(others), false, false, about()));
        clock.turn(SignInNotices.GAP);
        notices.tellWaiting();

        assertThat(mailedTo("ada@example.com")).startsWith("Google can no longer sign in")
                .contains("Since then: The Discord account with this email address can no longer sign in");
    }

    /** After two changes to later ones the same day there is a place for it all the same. */
    @Test
    void theOneOfTheOldestWayIsToldOfEachOfAFewChanges() {
        List<UserIdentity> later = IntStream.rangeClosed(1, 6)
                .mapToObj(n -> addedLater("later" + n + "@example.com", n)).toList();
        List<UserIdentity> all = Stream.concat(Stream.of(google), later.stream()).toList();
        List<String> mailed = mailedWithin(new MailLimit(200, clock));

        notices.changed(SignInWayChanged.removed(later.getLast(), all.subList(0, 6), false, false, about()));
        clock.turn(SignInNotices.GAP);
        notices.changed(SignInWayChanged.removed(later.get(4), all.subList(0, 5), false, false, about()));
        clock.turn(SignInNotices.GAP);
        notices.changed(SignInWayChanged.removed(google, later.subList(0, 4), false, false, about()));

        assertThat(mailed.stream().filter("ada@example.com"::equals)).hasSize(3);
        assertThat(mailed).hasSize(9);
    }

    /** The way with the address, added so many days before now. */
    private UserIdentity addedBefore(String address, int days) {
        UserIdentity way = way(SignInProvider.DISCORD, address, address, true);
        way.setCreatedAt(clock.instant().minus(Duration.ofDays(days)));
        return way;
    }

    /** Adds one with each of the addresses to the ways, all told of in one message. */
    private void addTogether(List<UserIdentity> ways, String... addresses) {
        for (String address : addresses) {
            UserIdentity way = addedBefore(address, 0);
            notices.changed(SignInWayChanged.added(way, List.copyOf(ways), about(true, false)));
            ways.add(way);
        }
        allAreTold();
    }

    /** Also those that wait for longer, as several were told that day; what comes next is told on its own. */
    private void allAreTold() {
        clock.turn(SignInNotices.LONG_GAP);
        notices.tellWaiting();
        clock.turn(SignInNotices.LONG_GAP);
    }

    private void remove(List<UserIdentity> ways, UserIdentity way) {
        removeSoon(ways, way);
        allAreTold();
    }

    /** Removes the way, told of together with others soon after it. */
    private void removeSoon(List<UserIdentity> ways, UserIdentity way) {
        ways.remove(way);
        notices.changed(SignInWayChanged.removed(way, List.copyOf(ways), false, false, about()));
    }

    /** However many ways are added in a day, each in a message of its own. */
    @Test
    void theOneOfTheOldestWayIsToldOfEachAdded() {
        List<UserIdentity> ways = new ArrayList<>(List.of(addedBefore("ada@example.com", 60)));
        List<String> mailed = mailedWithin(new MailLimit(200, clock));

        for (int n = 1; n <= Users.MOST_ADDED_A_DAY; n++) {
            addTogether(ways, "x" + n + "@example.com");
        }

        assertThat(mailed.stream().filter("ada@example.com"::equals)).hasSize(Users.MOST_ADDED_A_DAY);
    }

    @Test
    void theOneOfTheOldestWayIsToldThatItIsGone_afterSeveralWereAdded() {
        UserIdentity oldest = addedBefore("ada@example.com", 60);
        List<UserIdentity> ways = new ArrayList<>(List.of(oldest, addedBefore("x0@example.com", 8)));
        List<String> mailed = mailedWithin(new MailLimit(200, clock));
        addTogether(ways, "x1@example.com");
        addTogether(ways, "x2@example.com");
        addTogether(ways, "x3@example.com");
        mailed.clear();

        remove(ways, oldest);

        assertThat(mailed).startsWith("ada@example.com");
    }

    /** After as many changes as a day allows to ways added that day, whichever of the user's others it is. */
    @ParameterizedTest
    @CsvSource({"1, 60, 30", "3, 60, 30", "5, 60, 30", "1, 30, 60", "3, 30, 60", "5, 30, 60"})
    void whoeverHasAWayThatIsGoneIsToldSo_afterOtherChangesTheSameDay(int removedBefore, int days, int others) {
        UserIdentity gone = addedBefore("ada@example.com", days);
        List<UserIdentity> ways = new ArrayList<>(days > others ? List.of(gone, addedBefore("b@example.com", others))
                : List.of(addedBefore("b@example.com", others), gone));
        List<String> mailed = mailedWithin(new MailLimit(200, clock));
        addTogether(ways, "x1@example.com");
        addTogether(ways, "x2@example.com", "x3@example.com", "x4@example.com", "x5@example.com");
        for (int n = 0; n < removedBefore; n++) {
            remove(ways, ways.getLast());
        }
        mailed.clear();

        remove(ways, gone);

        assertThat(mailed).contains("ada@example.com");
    }

    /**
     * Somebody who has all the other ways a user may have, there for a while, removes them one by one, and then the
     * user's, the last added: there is an email left to tell them.
     */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void whoeverHasTheLastAddedWayIsToldThatItIsGone_afterAllTheOthersThatMayBeRemoved(boolean oneByOne) {
        List<UserIdentity> ways = new ArrayList<>(IntStream.rangeClosed(1, Users.MOST_WAYS - 1)
                .mapToObj(n -> addedBefore("x" + n + "@example.com", 60 - n)).toList());
        UserIdentity theirs = addedBefore("ada@example.com", 2);
        ways.add(theirs);
        List<String> mailed = mailedWithin(new MailLimit(200, clock));

        for (UserIdentity way : List.copyOf(ways.subList(1, ways.size() - 1))) {
            removeSoon(ways, way);
            if (oneByOne) {
                allAreTold();
            }
        }
        mailed.clear();
        removeSoon(ways, theirs);
        allAreTold();

        assertThat(mailed).contains("ada@example.com");
    }

    /** Nor when another change came before it, on a day with room for many. */
    @Test
    void theOneOfTheOldestWayIsToldFirst_afterAnotherChangeToo() {
        List<UserIdentity> later = IntStream.rangeClosed(1, 5)
                .mapToObj(n -> addedLater("later" + n + "@example.com", n)).toList();
        List<UserIdentity> left = Stream.concat(Stream.of(google), later.subList(0, 4).stream()).toList();
        List<String> mailed = mailedWithin(new MailLimit(200, clock));
        notices.changed(SignInWayChanged.removed(later.getLast(), left, false, false, about()));
        assertThat(mailed).hasSize(6).startsWith("ada@example.com").endsWith("later5@example.com");
        mailed.clear();

        notices.changed(SignInWayChanged.removed(google, later.subList(0, 4), false, false, about()));
        clock.turn(SignInNotices.GAP);
        notices.tellWaiting();

        assertThat(mailed).as("the sixth to a later one").containsExactly("ada@example.com", "later1@example.com");
    }

    /** One the mail server or Telegram has not taken yet is tried again for a day, but not for somebody gone. */
    @Test
    void aMessageTriedAgainIsWantedUntilTheAccountIsDeleted() {
        notices.changed(SignInWayChanged.added(discord, List.of(chat, google), about()));
        ArgumentCaptor<BooleanSupplier> chats = ArgumentCaptor.forClass(BooleanSupplier.class);
        ArgumentCaptor<BooleanSupplier> mails = ArgumentCaptor.forClass(BooleanSupplier.class);
        verify(telegram).send(any(), any(), chats.capture());
        verify(mail).send(any(), any(), any(), any(), mails.capture());
        clock.turn(Duration.ofHours(27));
        notices.tellWaiting();
        assertThat(chats.getValue().getAsBoolean() && mails.getValue().getAsBoolean()).isTrue();

        notices.accountDeleted(new Users.AccountDeleted(user));

        assertThat(chats.getValue().getAsBoolean() || mails.getValue().getAsBoolean()).isFalse();
    }

    /** It may come a day late. */
    @Test
    void aMessageSaysWhenItWasSo() {
        notices.changed(SignInWayChanged.added(discord, List.of(chat), about()));

        assertThat(sentToChat()).endsWith("\n\nAs of 2026-12-25 12:00 UTC.");
    }

    @Test
    void oneRemovedAndAddedAgainWhileItWaitedIsNotToldThatItIsGone() {
        notices.changed(SignInWayChanged.added(chat, List.of(google, discord), about()));
        clearInvocations(mail);

        notices.changed(SignInWayChanged.removed(discord, List.of(google, chat), false, false, about()));
        notices.changed(SignInWayChanged.added(discord, List.of(google, chat), about()));
        clock.turn(SignInNotices.GAP);
        notices.tellWaiting();

        assertThat(mailedTo("ada@example.com")).contains("- Discord was removed\n- Discord was added\n");
        verify(mail, never()).send(eq("eve@example.com"), anyString(), anyString(), any(), any());
    }

    @Test
    void nothingIsKeptWhereNeitherIsSetUp() {
        when(telegram.enabled()).thenReturn(false);
        when(mail.enabled()).thenReturn(false);

        notices.changed(SignInWayChanged.added(discord, List.of(chat), about()));
        when(telegram.enabled()).thenReturn(true);
        notices.tellWaiting();

        verify(telegram, never()).send(any(), any(), any());
    }

    @Test
    void withoutAPublicAddressTheTextSaysWhereToLook() {
        new SignInNotices(telegram, mail, " ", clock).changed(SignInWayChanged.added(discord, List.of(chat), about()));

        assertThat(sentToChat()).contains("under \"Ways to sign in...\"").doesNotContain("http");
    }
}
