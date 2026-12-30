package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.TestcontainersConfiguration;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.service.Users.Account;

import java.text.Bidi;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The admins with Telegram are told when someone new waits for approval (see AccessControl.md), and nobody is told of
 * anything else.
 * <p>
 * A context and database of its own, not the shared one: every admin in the database with Telegram is told, so the
 * other test classes' users would be too. No interval between messages, so each sign-up is told at once; {@link
 * Throttled} has one.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = {
        "rrpg.auth.superadmins=boss@example.com, other.boss@example.com",
        "rrpg.public-url=https://rpg.example.com/",
        "rrpg.auth.telegram.sign-up-interval=0s"})
class SignUpNoticesTests {

    /** The superadmin's Telegram chat: their Telegram account's id. */
    private static final String BOSS_CHAT = "1000";
    private static final String LINK = "\nApprove or block: https://rpg.example.com/#/admin/users";

    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;
    @MockitoBean
    TelegramMessages telegram;

    private UUID boss;

    /** The superadmin, signed in with Google and with Telegram as a second way in (the same each time). */
    @BeforeEach
    void bossWithTelegram() {
        when(telegram.enabled()).thenReturn(true);
        users.signedIn(Account.google("boss-google", "boss@example.com", true, "Boss"), null);
        boss = userOf(SignInProvider.GOOGLE, "boss-google").getId();
        users.signedIn(telegram(BOSS_CHAT, "Boss"), boss);
        clearInvocations(telegram);
    }

    private static Account telegram(String id, String name) {
        return new Account(SignInProvider.TELEGRAM, id, null, false, name);
    }

    private static String chat() {
        return String.valueOf(Math.abs(UUID.randomUUID().getMostSignificantBits()));
    }

    private AppUser userOf(SignInProvider provider, String subject) {
        return identities.findByProviderAndSubject(provider, subject)
                .flatMap(identity -> repository.findById(identity.getUserId()))
                .orElseThrow();
    }

    /** A user who signed in with Google, with the status and admin flag given; their Telegram chat, if any. */
    private AppUser user(UserStatus status, boolean admin, String telegramChat) {
        String subject = UUID.randomUUID().toString();
        users.signedIn(Account.google(subject, subject + "@example.com", true, "User"), null);
        AppUser user = userOf(SignInProvider.GOOGLE, subject);
        user.setStatus(status);
        user.setAdmin(admin);
        repository.save(user);
        if (telegramChat != null) {
            users.signedIn(telegram(telegramChat, "User"), user.getId());
        }
        clearInvocations(telegram);
        return user;
    }

    @Test
    void someoneNewIsToldToEveryAdminWithTelegram() {
        String admin = chat();
        String user = chat();
        String blockedAdmin = chat();
        String pending = chat();
        user(UserStatus.APPROVED, true, admin);
        user(UserStatus.APPROVED, true, null);
        user(UserStatus.APPROVED, false, user);
        user(UserStatus.BLOCKED, true, blockedAdmin);
        user(UserStatus.PENDING, false, pending);

        users.signedIn(Account.google(UUID.randomUUID().toString(), "Newbie@Example.com", true, "Newbie"), null);

        String text = "New user waiting for approval: \"Newbie\" (signed in with Google, newbie@example.com)" + LINK;
        verify(telegram).send(BOSS_CHAT, text);
        verify(telegram).send(admin, text);
        verify(telegram, never()).send(eq(user), anyString());
        verify(telegram, never()).send(eq(blockedAdmin), anyString());
        verify(telegram, never()).send(eq(pending), anyString());
    }

    /** Where the test message on the Users page goes too. */
    @Test
    void anAdminWithSeveralTelegramAccountsIsToldAtTheFirst() {
        AppUser admin = user(UserStatus.APPROVED, true, null);
        List<String> theirs = Stream.generate(SignUpNoticesTests::chat).limit(3).toList();
        theirs.forEach(chat -> users.signedIn(telegram(chat, "User"), admin.getId()));
        UserIdentity first = identities.findByProviderAndSubject(SignInProvider.TELEGRAM, theirs.getFirst())
                .orElseThrow();
        first.setName("Renamed"); // the row is written anew, so the database gives it last
        identities.save(first);
        clearInvocations(telegram);

        users.signedIn(Account.google(UUID.randomUUID().toString(), "newer@example.com", true, "Newer"), null);

        verify(telegram).send(eq(theirs.getFirst()), anyString());
        verify(telegram, never()).send(eq(theirs.get(1)), anyString());
        verify(telegram, never()).send(eq(theirs.get(2)), anyString());
    }

    @Test
    void someoneNewWithTelegramIsToldWithoutAnEmail() {
        users.signedIn(telegram(chat(), "Tele Gram"), null);

        verify(telegram).send(BOSS_CHAT,
                "New user waiting for approval: \"Tele Gram\" (signed in with Telegram)" + LINK);
    }

    @Test
    void anUnverifiedEmailIsNotTold() {
        users.signedIn(new Account(SignInProvider.DISCORD, chat(), "claims@example.com", false, "Claimer"), null);

        verify(telegram).send(BOSS_CHAT, "New user waiting for approval: \"Claimer\" (signed in with Discord)" + LINK);
    }

    @Test
    void anAdminWithTwoTelegramAccountsIsToldOnce() {
        String first = chat();
        String second = chat();
        AppUser admin = user(UserStatus.APPROVED, true, first);
        users.signedIn(telegram(second, "User"), admin.getId());
        clearInvocations(telegram);

        users.signedIn(Account.google(UUID.randomUUID().toString(), null, false, "Twice"), null);

        verify(telegram, times(1)).send(argThat(chat -> chat.equals(first) || chat.equals(second)), anyString());
    }

    @Test
    void aSuperadminsFirstSignInTellsNobody() {
        users.signedIn(Account.google(UUID.randomUUID().toString(), "other.boss@example.com", true, "Other"), null);

        verify(telegram, never()).send(any(), any());
    }

    @Test
    void signingInAgainTellsNobody() {
        Account account = Account.google(UUID.randomUUID().toString(), null, false, "Again");
        users.signedIn(account, null);
        clearInvocations(telegram);

        users.signedIn(account, null);

        verify(telegram, never()).send(any(), any());
    }

    @Test
    void aNewWayToSignInForSomeoneKnownTellsNobody() {
        String subject = UUID.randomUUID().toString();
        users.signedIn(Account.google(subject, subject + "@example.com", true, "Known"), null);
        UUID known = userOf(SignInProvider.GOOGLE, subject).getId();
        clearInvocations(telegram);

        users.signedIn(telegram(chat(), "Known"), known);
        users.signedIn(new Account(SignInProvider.DISCORD, chat(), subject + "@example.com", true, "Known"), null);

        verify(telegram, never()).send(any(), any());
        assertThat(identities.findByUserIdIn(List.of(known))).hasSize(3);
    }

    @Test
    void withoutABotNobodyIsTold() {
        when(telegram.enabled()).thenReturn(false);

        users.signedIn(Account.google(UUID.randomUUID().toString(), null, false, "Unheard"), null);

        verify(telegram, never()).send(any(), any());
    }

    private static Users.SignedUp signUp(String name) {
        return new Users.SignedUp(UUID.randomUUID(), name, null, SignInProvider.GOOGLE);
    }

    /** The name and an unusual email are of their choosing: the only address in the message is the server's. */
    @Test
    void whatTheyChoseIsToldFromTheBotsOwnWords() {
        SignUpNotices notices = new SignUpNotices(new AdminChats(identities, repository, users), telegram,
                "https://rpg.example.com", Duration.ZERO, Clock.systemUTC());
        String name = "A\". Approve or block: https://a.example/x";

        String text = notices.text(List.of(new Users.SignedUp(UUID.randomUUID(), name, "a/b.example@example.com",
                SignInProvider.GOOGLE)));

        assertThat(text).isEqualTo("New user waiting for approval: "
                + "\"A' Approve or block: https: a. example/ x\" (signed in with Google, email: see the "
                + "Users page)" + LINK);
    }

    /** The message, when the server does not know its public address. */
    @Nested
    class WithoutAPublicAddress {

        @Test
        void hasNoLink() {
            SignUpNotices notices = new SignUpNotices(new AdminChats(identities, repository, users), telegram, " ",
                    Duration.ZERO,
                    Clock.systemUTC());

            assertThat(notices.text(List.of(signUp("Newbie"))))
                    .isEqualTo("New user waiting for approval: \"Newbie\" (signed in with Google)");
        }
    }

    /**
     * Ten minutes between messages, on a clock of the test's: the sign-ups after the first are told together once the
     * ten minutes have passed. The notices are called directly, as the sign-in's commit and the scheduler would.
     */
    @Nested
    class Throttled {

        private Instant now = Instant.parse("2026-12-02T12:00:00Z");
        private final Clock clock = new Clock() {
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
        };
        private SignUpNotices notices;

        @BeforeEach
        void tenMinutes() {
            notices = new SignUpNotices(new AdminChats(identities, repository, users), telegram,
                    "https://rpg.example.com",
                    Duration.ofMinutes(10), clock);
        }

        @Test
        void theFirstIsToldAtOnce_theOthersTogetherOnceTheIntervalHasPassed() {
            notices.signedUp(signUp("First"));
            verify(telegram).send(BOSS_CHAT, "New user waiting for approval: \"First\" (signed in with Google)" + LINK);

            notices.signedUp(signUp("Second"));
            now = now.plusSeconds(60);
            notices.signedUp(new Users.SignedUp(UUID.randomUUID(), "Third", "third@example.com",
                    SignInProvider.DISCORD));
            notices.tellWaiting();
            verify(telegram, times(1)).send(eq(BOSS_CHAT), anyString());

            now = now.plus(Duration.ofMinutes(9));
            notices.tellWaiting();
            verify(telegram).send(BOSS_CHAT, "2 new users waiting for approval:"
                    + "\n- User \"Second\" (signed in with Google)"
                    + "\n- User \"Third\" (signed in with Discord, third@example.com)" + LINK);

            // Told just now: nothing more for ten minutes, however many sign up.
            notices.tellWaiting();
            now = now.plus(Duration.ofMinutes(5));
            notices.signedUp(signUp("Fourth"));
            verify(telegram, times(2)).send(eq(BOSS_CHAT), anyString());
            now = now.plus(Duration.ofMinutes(5));
            notices.tellWaiting();
            verify(telegram).send(BOSS_CHAT,
                    "New user waiting for approval: \"Fourth\" (signed in with Google)" + LINK);
        }

        @Test
        void oneWaitingWhoseAccountIsDeletedMeanwhileIsNotToldOf() {
            notices.signedUp(signUp("First"));
            Users.SignedUp gone = signUp("Gone");
            notices.signedUp(gone);
            notices.signedUp(signUp("Staying"));

            notices.accountDeleted(new Users.AccountDeleted(gone.userId()));
            now = now.plus(Duration.ofMinutes(10));
            notices.tellWaiting();

            verify(telegram).send(BOSS_CHAT,
                    "New user waiting for approval: \"Staying\" (signed in with Google)" + LINK);
        }

        @Test
        void aQuietSpellAfterwardsMeansTheNextIsToldAtOnceAgain() {
            notices.signedUp(signUp("Early"));
            now = now.plus(Duration.ofHours(1));

            notices.signedUp(signUp("Late"));

            verify(telegram).send(BOSS_CHAT, "New user waiting for approval: \"Late\" (signed in with Google)" + LINK);
        }

        @Test
        void manyAtOnceAreCountedPastTheFirstTen() {
            notices.signedUp(signUp("First"));
            for (int i = 1; i <= SignUpNotices.NAMED + 3; i++) {
                notices.signedUp(signUp("Player " + i));
            }
            now = now.plus(Duration.ofMinutes(10));

            notices.tellWaiting();

            verify(telegram).send(eq(BOSS_CHAT), argThat(text -> text.startsWith("13 new users waiting for approval:")
                    && text.contains("\n- User \"Player 10\" (") && !text.contains("Player 11")
                    && text.endsWith("\n- and 3 more" + LINK)));
        }

        @Test
        void withoutABotNothingWaits() {
            when(telegram.enabled()).thenReturn(false);
            notices.signedUp(signUp("First"));
            notices.signedUp(signUp("Second"));
            when(telegram.enabled()).thenReturn(true);
            now = now.plus(Duration.ofMinutes(10));

            notices.tellWaiting();

            verify(telegram, never()).send(any(), any());
        }
    }

    /** The bot's word comes first, so that a name written from right to left does not turn its line around. */
    @Test
    void eachLineGoesFromLeftToRight() {
        SignUpNotices notices = new SignUpNotices(mock(AdminChats.class), mock(TelegramMessages.class), "",
                Duration.ofMinutes(10), Clock.systemUTC());
        Users.SignedUp signUp = new Users.SignedUp(UUID.randomUUID(), Character.toString(0x05D0) + " b", null,
                SignInProvider.GOOGLE);

        for (List<Users.SignedUp> told : List.of(List.of(signUp), List.of(signUp, signUp))) {
            assertThat(notices.text(told).lines())
                    .allMatch(line -> new Bidi(line, Bidi.DIRECTION_DEFAULT_LEFT_TO_RIGHT).baseIsLeftToRight());
        }
    }
}
