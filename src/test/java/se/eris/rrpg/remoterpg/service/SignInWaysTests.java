package se.eris.rrpg.remoterpg.service;

import org.awaitility.Awaitility;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.SignInWayDto;
import se.eris.rrpg.remoterpg.dto.SignInWayDto.Removal;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.service.SignInWays.SignedInWith;
import se.eris.rrpg.remoterpg.service.Users.Account;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Listing and removing the ways a user signs in: who may remove which, and what goes with it. */
@ApplicationTest
class SignInWaysTests {

    @Autowired
    SignInWays ways;
    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    PlatformTransactionManager transactions;
    @Autowired
    JdbcTemplate jdbc;

    private static String unique(String name) {
        return name + "-" + UUID.randomUUID() + "@example.com";
    }

    private static Account google(String email) {
        return Account.google(UUID.randomUUID().toString(), email, true, "Google name");
    }

    private static Account discord(String email) {
        return new Account(SignInProvider.DISCORD, UUID.randomUUID().toString(), email, true, "Discord name");
    }

    private static Account telegram() {
        return new Account(SignInProvider.TELEGRAM, UUID.randomUUID().toString(), null, false, "Telegram name");
    }

    /** A new user who signs in with the first account, and has added the others in that order. */
    private UUID userWith(Account first, Account... added) {
        users.signedIn(first, null);
        UUID user = users.userOf(first).orElseThrow().getId();
        for (Account account : added) {
            users.signedIn(account, user);
        }
        return user;
    }

    /** Makes the way one that was added so long ago. */
    private void addedAgo(Account account, Duration ago) {
        UserIdentity way = identities.findByProviderAndSubject(account.provider(), account.subject()).orElseThrow();
        way.setCreatedAt(Instant.now().minus(ago));
        identities.save(way);
    }

    private UUID idOf(Account account) {
        return identities.findByProviderAndSubject(account.provider(), account.subject()).orElseThrow().getId();
    }

    private static SignedInWith justNow(Account account) {
        return new SignedInWith(account, Instant.now());
    }

    private static SignedInWith aWhileAgo(Account account) {
        return new SignedInWith(account, null);
    }

    private List<SignInWayDto> list(UUID user, SignedInWith with) {
        return ways.own(user, with, _ -> false);
    }

    private static void refused(org.assertj.core.api.ThrowableAssert.ThrowingCallable call, HttpStatus status) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ResponseStatusException.class,
                refusal -> assertThat(refusal.getStatusCode()).isEqualTo(status));
    }

    @Nested
    class OnesOwn {

        @Test
        void areListedTheOldestFirst_withWhichIsInUseAndWhatMayBeRemoved() {
            Account first = google(unique("first"));
            Account second = discord(unique("second"));
            Account third = telegram();
            UUID user = userWith(first, second, third);

            List<SignInWayDto> shown = ways.own(user, aWhileAgo(second), idOf(third)::equals);

            assertThat(shown).extracting(SignInWayDto::provider)
                    .containsExactly(SignInProvider.GOOGLE, SignInProvider.DISCORD, SignInProvider.TELEGRAM);
            assertThat(shown).extracting(SignInWayDto::current).containsExactly(false, true, false);
            assertThat(shown).extracting(SignInWayDto::removal)
                    .containsExactly(Removal.WAIT, Removal.SIGN_IN_AGAIN, Removal.ALLOWED);
            assertThat(shown).extracting(SignInWayDto::boardOpen).containsExactly(false, false, true);
            assertThat(shown.getFirst().email()).isEqualTo(first.email());
        }

        /** A provider's name may hold what does not show, or turns the text round. */
        @Test
        void areShownByTheirNamesTidied() {
            char turned = (char) 0x202E;
            Account odd = new Account(SignInProvider.TELEGRAM, UUID.randomUUID().toString(), null, false,
                    " Ol" + turned + "le ");
            Account nameless = new Account(SignInProvider.TELEGRAM, UUID.randomUUID().toString(), null, false,
                    String.valueOf(turned));
            UUID user = userWith(odd, nameless);

            assertThat(list(user, justNow(odd))).extracting(SignInWayDto::name).containsExactly("Olle", null);
        }

        @Test
        void theOnlyOneStays() {
            Account only = telegram();
            UUID user = userWith(only);

            assertThat(list(user, justNow(only))).singleElement().returns(Removal.LAST, SignInWayDto::removal);
            refused(() -> ways.removeOwn(user, justNow(only), idOf(only)), HttpStatus.CONFLICT);
            assertThat(users.userOf(only)).isPresent();
        }

        @Test
        void aNewerOneIsRemovedWithAnOlderOne() {
            Account old = google(unique("old"));
            Account added = telegram();
            UUID user = userWith(old, added);

            assertThat(ways.removeOwn(user, aWhileAgo(old), idOf(added))).get()
                    .returns(added.subject(), UserIdentity::getSubject);

            assertThat(users.userOf(added)).isEmpty();
            assertThat(users.userOf(old)).isPresent();
        }

        /** Whoever got at a signed-in browser and added a way of their own cannot lock the owner out with it. */
        @Test
        void anOlderOneIsNotRemovedWithANewerOne_evenJustSignedInWith() {
            Account owners = google(unique("owner"));
            Account theirs = telegram();
            UUID user = userWith(owners, theirs);

            refused(() -> ways.removeOwn(user, justNow(theirs), idOf(owners)), HttpStatus.CONFLICT);

            assertThat(users.userOf(owners)).isPresent();
        }

        @Test
        void theOneInUseIsRemovedOnlyJustAfterSigningInWithIt() {
            Account old = google(unique("retired"));
            Account added = telegram();
            UUID user = userWith(old, added);
            addedAgo(old, Duration.ofDays(30));
            addedAgo(added, SignInWays.WAIT);

            refused(() -> ways.removeOwn(user, aWhileAgo(old), idOf(old)), HttpStatus.CONFLICT);
            assertThat(ways.removeOwn(user, justNow(old), idOf(old))).isPresent();

            assertThat(users.userOf(added)).get().returns(user, AppUser::getId);
        }

        /** One added lately, perhaps by somebody else at the browser, is not left as the only one. */
        @Test
        void theOldestStaysUntilAnotherHasBeenThereForAWeek() {
            Account owners = telegram();
            Account added = telegram();
            UUID user = userWith(owners, added);
            addedAgo(owners, Duration.ofDays(30));
            addedAgo(added, SignInWays.WAIT.minusMinutes(1));
            Instant until = identities.findById(idOf(added)).orElseThrow().getCreatedAt().plus(SignInWays.WAIT);

            for (SignedInWith with : List.of(justNow(owners), aWhileAgo(owners), justNow(added))) {
                assertThat(list(user, with).getFirst()).returns(Removal.WAIT, SignInWayDto::removal)
                        .returns(until, SignInWayDto::removableAt);
                refused(() -> ways.removeOwn(user, with, idOf(owners)), HttpStatus.CONFLICT);
            }

            addedAgo(added, SignInWays.WAIT);
            assertThat(list(user, justNow(added)).getFirst()).returns(Removal.SIGN_IN_AGAIN, SignInWayDto::removal)
                    .returns(null, SignInWayDto::removableAt);
            assertThat(ways.removeOwn(user, justNow(owners), idOf(owners))).isPresent();
        }

        @Test
        void aNewerOneInUseGoesWithoutWaiting_whenAnOlderOneStays() {
            Account old = telegram();
            Account added = telegram();
            UUID user = userWith(old, added);

            assertThat(ways.removeOwn(user, justNow(added), idOf(added))).isPresent();
        }

        @Test
        void oneGoneAlreadyIsNoError_andOneOfSomebodyElseIsNotTouched() {
            Account mine = telegram();
            UUID user = userWith(mine, telegram());
            Account others = telegram();
            userWith(others, telegram());

            assertThat(ways.removeOwn(user, justNow(mine), UUID.randomUUID())).isEmpty();
            assertThat(ways.removeOwn(user, justNow(mine), idOf(others))).isEmpty();
            assertThat(users.userOf(others)).isPresent();
        }

        /** The browser's own way was removed since its request was let in: it can neither list nor remove any more. */
        @Test
        void aBrowserSignedInWithARemovedOneIsRefused() {
            Account old = telegram();
            Account added = telegram();
            Account third = telegram();
            UUID user = userWith(old, added, third);
            UUID thirdId = idOf(third);
            ways.removeOwn(user, justNow(old), idOf(added));

            refused(() -> ways.removeOwn(user, justNow(added), thirdId), HttpStatus.UNAUTHORIZED);
            refused(() -> list(user, justNow(added)), HttpStatus.UNAUTHORIZED);
        }

        @Test
        void aRemovedOneIsAnAccountOfItsOwnWhenSignedInWithAgain() {
            Account old = google(unique("stays"));
            Account added = telegram();
            UUID user = userWith(old, added);
            ways.removeOwn(user, justNow(old), idOf(added));

            assertThat(users.signedIn(added, null)).isEqualTo(ServerRole.PENDING);

            assertThat(users.userOf(added).orElseThrow().getId()).isNotEqualTo(user);
        }
    }

    @Nested
    class TheAccountsEmail {

        private String emailOf(UUID user) {
            return repository.findById(user).orElseThrow().getEmail();
        }

        @Test
        void becomesThatOfTheOldestLeftWithOne_whenItCameFromTheOneRemoved() {
            String left = unique("left");
            String last = unique("last");
            Account first = telegram();
            Account removed = google(last);
            UUID user = userWith(first, discord(left), removed);
            assertThat(emailOf(user)).isEqualTo(last);

            assertThat(list(user, justNow(first)).getLast()).returns(true, SignInWayDto::emailChanges)
                    .returns(left, SignInWayDto::emailAfter);
            ways.removeOwn(user, justNow(first), idOf(removed));

            assertThat(emailOf(user)).isEqualTo(left);
        }

        /**
         * The account of the one removed has another email now, not verified, than the one it gave the user: that one
         * does not stay the user's, or whoever has it at any provider would sign in to the account.
         */
        @Test
        void doesNotStayWhenNoneLeftHasIt_whateverTheOneRemovedHasNow() {
            String given = unique("given");
            Account first = telegram();
            Account removed = discord(given);
            UUID user = userWith(first, removed);
            users.signedIn(new Account(SignInProvider.DISCORD, removed.subject(), unique("changed"), false, "D"), null);
            assertThat(emailOf(user)).isEqualTo(given);

            assertThat(list(user, justNow(first)).getLast()).returns(true, SignInWayDto::emailChanges)
                    .returns(false, SignInWayDto::emailVerified);
            ways.removeOwn(user, justNow(first), idOf(removed));

            assertThat(emailOf(user)).isNull();
            assertThat(users.record(google(given), null).userId()).isNotEqualTo(user);
            assertThat(users.record(removed, null).userId()).isNotEqualTo(user);
        }

        @Test
        void isNoneWhenNoneIsLeftWithOne() {
            Account first = telegram();
            Account removed = google(unique("gone"));
            UUID user = userWith(first, removed);

            assertThat(list(user, justNow(first)).getLast()).returns(true, SignInWayDto::emailChanges)
                    .returns(null, SignInWayDto::emailAfter);
            ways.removeOwn(user, justNow(first), idOf(removed));

            assertThat(emailOf(user)).isNull();
        }

        @Test
        void staysWhenAnotherHasTheSame_whichWouldAddTheRemovedOneAgain() {
            String email = unique("both");
            Account first = google(email);
            Account same = discord(email);
            UUID user = userWith(first, same);

            assertThat(list(user, justNow(first)).getLast()).returns(false, SignInWayDto::emailChanges)
                    .returns(SignInProvider.GOOGLE, SignInWayDto::sameEmailAs);
            ways.removeOwn(user, justNow(first), idOf(same));

            assertThat(emailOf(user)).isEqualTo(email);
        }
    }

    @Nested
    class ByAnAdmin {

        private final Users.Actor admin = new Users.Actor(ServerRole.ADMIN, UUID.randomUUID());
        private final Users.Actor superadmin = new Users.Actor(ServerRole.SUPERADMIN, UUID.randomUUID());

        @Test
        void anOldOneTheUserCanNoLongerUseIsRemoved_butNeverTheLast() {
            Account lost = google(unique("lost"));
            Account left = telegram();
            UUID user = userWith(lost, left);

            assertThat(ways.of(admin, user, _ -> false)).extracting(SignInWayDto::removal)
                    .containsOnly(Removal.ALLOWED);
            assertThat(ways.removeFor(admin, user, idOf(lost))).isPresent();

            assertThat(users.userOf(lost)).isEmpty();
            assertThat(ways.of(admin, user, _ -> false)).singleElement()
                    .returns(Removal.LAST, SignInWayDto::removal);
            refused(() -> ways.removeFor(admin, user, idOf(left)), HttpStatus.CONFLICT);
        }

        @Test
        void onlyAnAdminMay_andOnlyASuperadminAnAdmins() {
            Account first = telegram();
            Account second = telegram();
            UUID user = userWith(first, second);
            Users.Actor player = new Users.Actor(ServerRole.USER, UUID.randomUUID());
            refused(() -> ways.of(player, user, _ -> false), HttpStatus.FORBIDDEN);
            refused(() -> ways.removeFor(player, user, idOf(first)), HttpStatus.FORBIDDEN);

            AppUser stored = repository.findById(user).orElseThrow();
            stored.setStatus(UserStatus.APPROVED);
            stored.setAdmin(true);
            repository.save(stored);
            refused(() -> ways.of(admin, user, _ -> false), HttpStatus.FORBIDDEN);
            refused(() -> ways.removeFor(admin, user, idOf(first)), HttpStatus.FORBIDDEN);

            assertThat(ways.of(superadmin, user, _ -> false)).extracting(SignInWayDto::endsSignUpMessages)
                    .as("the bot tells them in the other one still").containsOnly(false);
            assertThat(ways.removeFor(superadmin, user, idOf(first))).isPresent();
        }

        @Test
        void theirOwnAreNotRemovedHere_norAnUnknownUsers() {
            Account first = telegram();
            UUID user = userWith(first, telegram());
            Users.Actor self = new Users.Actor(ServerRole.ADMIN, user);

            refused(() -> ways.removeFor(self, user, idOf(first)), HttpStatus.BAD_REQUEST);
            refused(() -> ways.of(admin, UUID.randomUUID(), _ -> false), HttpStatus.NOT_FOUND);
            refused(() -> ways.removeFor(admin, UUID.randomUUID(), idOf(first)), HttpStatus.NOT_FOUND);
        }
    }

    /**
     * The one whose email makes the user a superadmin stays, and no admin changes a superadmin's. With repositories of
     * its own: the superadmin of the shared database has more ways to sign in, from other tests.
     */
    @Nested
    class ASuperadmins {

        private final AppUser chief = new AppUser("root@example.com", "Chief", "Chief");
        private final Account google = Account.google("g", "root@example.com", true, "Chief");
        private final UserIdentity byEmail = new UserIdentity(chief.getId(), SignInProvider.GOOGLE, "g");
        private final UserIdentity chat = new UserIdentity(chief.getId(), SignInProvider.TELEGRAM, "t");
        private final AppUserRepository stored = mock(AppUserRepository.class);
        private final UserIdentityRepository storedWays = mock(UserIdentityRepository.class);
        private final ApplicationEventPublisher published = mock(ApplicationEventPublisher.class);
        private final Users access = new Users(stored, storedWays, mock(GameSessionRepository.class),
                new RrpgAuthProperties(true, List.of("root@example.com")), published,
                UserDirectory.asking(stored, storedWays));
        private final SignInWays theirs = new SignInWays(access, stored, storedWays, published);

        ASuperadmins() {
            byEmail.setEmail("root@example.com");
            byEmail.setEmailVerified(true);
            chat.setCreatedAt(byEmail.getCreatedAt().plusSeconds(60));
            when(stored.findById(chief.getId())).thenReturn(Optional.of(chief));
            when(stored.findLockedById(chief.getId())).thenReturn(Optional.of(chief));
            when(storedWays.findByUserIdIn(any())).thenReturn(List.of(chat, byEmail));
        }

        @Test
        void keepTheOneTheirRoleComesFrom() {
            assertThat(theirs.own(chief.getId(), justNow(google), _ -> false)).extracting(SignInWayDto::removal)
                    .containsExactly(Removal.SUPERADMIN, Removal.ALLOWED);

            refused(() -> theirs.removeOwn(chief.getId(), justNow(google), byEmail.getId()), HttpStatus.CONFLICT);
            verify(storedWays, never()).delete(any());
        }

        @Test
        void areToldThatTheMessagesAboutNewAccountsEndWithTheirOnlyTelegram() {
            assertThat(theirs.own(chief.getId(), justNow(google), _ -> false))
                    .extracting(SignInWayDto::endsSignUpMessages).containsExactly(false, true);
        }

        /** Named a superadmin since their last sign-in, they are not stored as approved yet. */
        @Test
        void areApprovedForTheEmailsAboutThem_whateverIsStored() {
            assertThat(chief.getStatus()).isNotEqualTo(UserStatus.APPROVED);

            theirs.removeOwn(chief.getId(), justNow(google), chat.getId());

            assertThat(told().about().approved()).isTrue();
        }

        @Test
        void areApprovedForTheEmailAboutTheWayThatMakesThemOne() {
            AppUser ada = new AppUser("ada@example.com", "Ada", "Ada");
            UserIdentity first = new UserIdentity(ada.getId(), SignInProvider.TELEGRAM, "a");
            when(stored.findById(ada.getId())).thenReturn(Optional.of(ada));
            when(stored.findLockedById(ada.getId())).thenReturn(Optional.of(ada));
            when(storedWays.findByUserIdIn(any())).thenReturn(List.of(first));

            access.record(google, ada.getId());

            assertThat(told().about()).isEqualTo(
                    new MailMessages.About(ada.getId(), true, ada.getCreatedAt(), true, false, false));
        }

        private SignInWayChanged told() {
            ArgumentCaptor<Object> event = ArgumentCaptor.forClass(Object.class);
            verify(published).publishEvent(event.capture());
            return (SignInWayChanged) event.getValue();
        }

        @Test
        void areNotChangedByAnotherSuperadmin() {
            Users.Actor other = new Users.Actor(ServerRole.SUPERADMIN, UUID.randomUUID());

            refused(() -> theirs.removeFor(other, chief.getId(), chat.getId()), HttpStatus.BAD_REQUEST);
            refused(() -> theirs.of(other, chief.getId(), _ -> false), HttpStatus.BAD_REQUEST);
        }
    }

    @Nested
    class SigningInAsAsked {

        @Test
        void oneToBeAddedThatIsAnotherAccountsIsRefused_byItselfOrItsVerifiedEmail() {
            UUID user = userWith(telegram());
            Account others = google(unique("others"));
            UUID other = userWith(others);
            Account sameEmail = discord(others.email());

            assertThatThrownBy(() -> users.record(others, user)).isInstanceOfSatisfying(Users.AnotherAccount.class,
                    refusal -> assertThat(refusal.again()).isFalse());
            assertThatThrownBy(() -> users.record(sameEmail, user)).isInstanceOf(Users.AnotherAccount.class);

            assertThat(users.userOf(others).orElseThrow().getId()).isEqualTo(other);
            assertThat(users.userOf(sameEmail)).isEmpty();
        }

        /** Another account picked by mistake on the provider's page is neither added nor made an account. */
        @Test
        void onceMoreCountsOnlyForThatOne() {
            Account first = telegram();
            Account second = telegram();
            UUID user = userWith(first, second);
            Users.AskedFor again = new Users.AskedFor(user, idOf(first));
            Account mistaken = telegram();

            assertThat(users.recordAsked(first, again)).returns(user, Users.Recorded::userId)
                    .returns(idOf(first), Users.Recorded::way);
            for (Account other : List.of(second, mistaken)) {
                assertThatThrownBy(() -> users.recordAsked(other, again))
                        .isInstanceOfSatisfying(Users.AnotherAccount.class,
                                refusal -> assertThat(refusal.again()).isTrue());
            }
            assertThat(users.userOf(mistaken)).isEmpty();
        }

        /**
         * A sign-in with the way the browser is signed in with, or with its verified email elsewhere, waits while that
         * way is removed: it read the way before it waited, and must not go by that once it is let on.
         */
        @Test
        void oneThatWaitedForTheRemovalOfTheBrowsersOwnIsRefused() throws Exception {
            for (boolean itself : new boolean[]{true, false}) {
                Account first = telegram();
                Account removed = google(unique("waited"));
                UUID user = userWith(first, removed);
                UUID removedId = idOf(removed);
                Account signedInWith = itself ? removed : discord(removed.email());
                Users.AskedFor asked = new Users.AskedFor(user, null, removedId, 0);

                CompletableFuture<Users.Recorded> waiting = new TransactionTemplate(transactions).execute(_ -> {
                    ways.removeOwn(user, justNow(first), removedId);
                    int holder = Objects.requireNonNull(jdbc.queryForObject("select pg_backend_pid()", Integer.class));
                    CompletableFuture<Users.Recorded> signIn = CompletableFuture.supplyAsync(() ->
                            users.recordAsked(signedInWith, asked));
                    Awaitility.await().atMost(Duration.ofSeconds(10)).until(() -> isWaitedFor(holder));
                    return signIn;
                });

                assertThatThrownBy(() -> waiting.get(10, TimeUnit.SECONDS))
                        .hasCauseInstanceOf(Users.AnotherAccount.class);
                assertThat(users.userOf(signedInWith)).isEmpty();
            }
        }

        /** Whether somebody waits for a lock that the connection with this process id holds. */
        private boolean isWaitedFor(int holder) {
            return Boolean.TRUE.equals(jdbc.queryForObject("select exists (select 1 from pg_stat_activity where "
                    + "wait_event_type = 'Lock' and ? = any(pg_blocking_pids(pid)))", Boolean.class, holder));
        }

        /** Removed, or the user blocked, between the reading of the request and the recording of its sign-in. */
        @Test
        void theBrowserThatAskedMustStillBeSignedIn() {
            Account first = telegram();
            Account removed = telegram();
            UUID user = userWith(first, removed);
            UUID removedId = idOf(removed);
            Account another = telegram();
            ways.removeOwn(user, justNow(first), removedId);

            for (Users.AskedFor asked : List.of(new Users.AskedFor(user, removedId, removedId, 0),
                    new Users.AskedFor(user, null, removedId, 0), new Users.AskedFor(user, null, idOf(first), 1))) {
                for (Account account : List.of(removed, another)) {
                    assertThatThrownBy(() -> users.recordAsked(account, asked))
                            .isInstanceOf(Users.AnotherAccount.class);
                }
            }

            assertThat(users.userOf(removed)).isEmpty();
            assertThat(users.userOf(another)).isEmpty();
            assertThat(users.recordAsked(another, new Users.AskedFor(user, null, idOf(first), 0)).userId())
                    .isEqualTo(user);
        }
    }

    /**
     * The user is told of a change once it is made, and of none that is refused; what is told: {@link SignInNotices}.
     */
    @Nested
    @RecordApplicationEvents
    class Changes {

        @Autowired
        ApplicationEvents published;

        private List<SignInWayChanged> changes() {
            return published.stream(SignInWayChanged.class).toList();
        }

        @Test
        void theFirstIsNone_andOneAddedIsTold_alsoOneAddedByItsEmail() {
            String email = unique("told");
            UUID user = userWith(google(email));
            assertThat(changes()).isEmpty();

            users.signedIn(discord(email), null);

            assertThat(changes()).singleElement().returns(user, SignInWayChanged::userId)
                    .returns(SignInWayChanged.Kind.ADDED, SignInWayChanged::kind)
                    .returns(false, change -> change.about().approved())
                    .satisfies(change -> assertThat(change.told()).extracting(SignInWayChanged.Contact::address)
                            .containsExactly(email));
        }

        /** How many emails are sent goes by the user they are about ({@link MailLimit}). */
        @Test
        void aChangeSaysWhomItIsAbout() {
            Account first = telegram();
            Account second = telegram();
            UUID user = userWith(first);
            AppUser stored = repository.findById(user).orElseThrow();
            stored.setStatus(UserStatus.APPROVED);
            repository.save(stored);

            users.signedIn(second, user);
            ways.removeOwn(user, justNow(first), idOf(second));

            assertThat(changes()).hasSize(2).extracting(SignInWayChanged::about)
                    .containsExactly(new MailMessages.About(user, true, stored.getCreatedAt(), true, false, false),
                            new MailMessages.About(user, true, stored.getCreatedAt(), false, false, false));
        }

        @Test
        void signingInWithOneOnceMoreIsNone_norIsARemovalThatIsRefused() {
            Account first = telegram();
            Account second = telegram();
            UUID user = userWith(first, second);
            published.clear();

            users.signedIn(second, null);
            refused(() -> ways.removeOwn(user, justNow(second), idOf(first)), HttpStatus.CONFLICT);

            assertThat(changes()).isEmpty();
        }

        /** Those removed since count too: or one added and removed over and over would send messages without end. */
        @Test
        void onlySoManyAreAddedInADay() {
            Account first = google(unique("many"));
            UUID user = userWith(first);
            for (int n = 0; n < Users.MOST_ADDED_A_DAY; n++) {
                Account added = telegram();
                users.signedIn(added, user);
                ways.removeOwn(user, justNow(first), idOf(added));
            }
            published.clear();
            Account more = telegram();
            Account sameEmail = discord(first.email());

            assertThatThrownBy(() -> users.signedIn(more, user)).isInstanceOf(Users.TooManyAdded.class);
            assertThatThrownBy(() -> users.signedIn(sameEmail, null)).isInstanceOf(Users.TooManyAdded.class);

            assertThat(changes()).isEmpty();
            assertThat(users.userOf(more)).isEmpty();
            assertThat(users.record(first, null).userId()).as("signing in as before").isEqualTo(user);
        }

        @Test
        void aUserHasOnlySoManyAtATime() {
            Account first = google(unique("full"));
            Account last = telegram();
            UUID user = userWith(first, telegram(), telegram(), telegram(), last);
            published.clear();
            Account more = telegram();
            Account sameEmail = discord(first.email());

            assertThatThrownBy(() -> users.signedIn(more, user))
                    .isInstanceOfSatisfying(Users.TooManyWays.class, full -> assertThat(full.asked()).isTrue());
            assertThatThrownBy(() -> users.signedIn(sameEmail, null))
                    .isInstanceOfSatisfying(Users.TooManyWays.class, full -> assertThat(full.asked()).isFalse());

            assertThat(changes()).isEmpty();
            assertThat(users.userOf(more)).isEmpty();
            assertThat(users.userOf(sameEmail)).isEmpty();
            assertThat(users.record(last, null).userId()).as("signing in as before").isEqualTo(user);
            ways.removeOwn(user, justNow(first), idOf(last));
            assertThat(users.record(sameEmail, null).userId()).as("one was removed").isEqualTo(user);
        }

        /** Both say no: the one the user can do something about is said. */
        @Test
        void thatThereAreAsManyAsThereMayBeIsSaidBeforeThatManyWereAddedToday() {
            Account first = google(unique("both"));
            Account removed = telegram();
            UUID user = userWith(first, removed);
            ways.removeOwn(user, justNow(first), idOf(removed));
            for (int n = 1; n < Users.MOST_ADDED_A_DAY; n++) {
                users.signedIn(telegram(), user);
            }

            assertThatThrownBy(() -> users.signedIn(telegram(), user)).isInstanceOf(Users.TooManyWays.class);
        }

        /** Who had more before there was a most keeps them, and adds none until there is room. */
        @Test
        void moreFromBeforeAreKept_andNoneIsAddedUntilThereIsRoom() {
            Account first = google(unique("more"));
            UUID user = userWith(first, telegram(), telegram(), telegram(), telegram());
            Account sixth = telegram();
            identities.save(new UserIdentity(user, sixth.provider(), sixth.subject()));
            assertThat(users.record(sixth, null).userId()).isEqualTo(user);
            assertThat(list(user, justNow(first))).hasSize(6);

            ways.removeOwn(user, justNow(first), idOf(sixth));

            assertThatThrownBy(() -> users.signedIn(sixth, user)).isInstanceOf(Users.TooManyWays.class);
        }

        /** Two sign-ins at the same moment: one gets the last place. */
        @Test
        void twoAtOnceDoNotBothGetTheLastPlace() throws Exception {
            UUID user = userWith(telegram(), telegram(), telegram(), telegram());
            List<Callable<Object>> both = List.of(() -> users.signedIn(telegram(), user),
                    () -> users.signedIn(telegram(), user));
            int refused = 0;

            try (ExecutorService threads = Executors.newFixedThreadPool(2)) {
                for (Future<Object> one : threads.invokeAll(both)) {
                    try {
                        one.get();
                    } catch (ExecutionException e) {
                        assertThat(e).hasCauseInstanceOf(Users.TooManyWays.class);
                        refused++;
                    }
                }
            }

            assertThat(refused).isEqualTo(1);
            assertThat(identities.findByUserIdIn(List.of(user))).hasSize(Users.MOST_WAYS);
        }

        /** Deleting the account and signing up again does not start the count anew. */
        @Test
        void theSameOneIsAddedOnlySoOftenInADay_toWhicheverUsers() {
            Account first = google(unique("again"));
            Account added = telegram();
            for (int n = 0; n < Users.MOST_ADDED_A_DAY; n++) {
                UUID user = userWith(first, added);
                new TransactionTemplate(transactions).executeWithoutResult(_ -> assertThat(
                        users.delete(user, new Users.DeletionStarted(true, null, 0, List.of()))).isTrue());
            }
            UUID user = userWith(first);
            published.clear();

            assertThatThrownBy(() -> users.signedIn(added, user)).isInstanceOf(Users.TooManyAdded.class);

            assertThat(changes()).isEmpty();
            assertThat(users.userOf(added)).isEmpty();
        }

        @Test
        void aBlockTellsOfNone() {
            UUID user = userWith(telegram(), telegram());
            published.clear();

            users.update(new Users.Actor(ServerRole.ADMIN, UUID.randomUUID()), user,
                    new UpdateUserRequest(UserStatus.BLOCKED, null, null, null));

            assertThat(identities.findByUserIdIn(List.of(user))).hasSize(1);
            assertThat(changes()).isEmpty();
        }

        @Test
        void oneRemovedIsToldAsRemovedByWhoDid() {
            Account first = telegram();
            Account second = telegram();
            Account third = telegram();
            UUID user = userWith(first, second, third);
            published.clear();

            ways.removeOwn(user, justNow(first), idOf(third));
            ways.removeFor(new Users.Actor(ServerRole.ADMIN, UUID.randomUUID()), user, idOf(first));

            assertThat(changes()).extracting(SignInWayChanged::kind)
                    .containsExactly(SignInWayChanged.Kind.REMOVED, SignInWayChanged.Kind.REMOVED_BY_ADMIN);
            assertThat(changes().getLast().told()).extracting(SignInWayChanged.Contact::address)
                    .containsExactly(second.subject());
            assertThat(changes().getLast().own()).extracting(SignInWayChanged.Contact::address)
                    .containsExactly(first.subject());
        }
    }
}
