package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.dto.UserSettingsChange;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.service.UserChanges;
import se.eris.rrpg.remoterpg.service.UserSettingsService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.Account;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;
import se.eris.rrpg.remoterpg.service.UsersProbe;

import java.util.ArrayList;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.List;
import java.util.Queue;
import java.util.Random;
import java.util.Set;
import java.util.stream.Stream;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * Who is signed in, what they may do and whether they are blocked are answered from the users kept in memory, with no
 * statement, and are what the database holds all the same: every change of a user, however it is made, is seen by
 * the next question, and while one is under way the database is asked.
 */
@ApplicationTest
class UserDirectoryTests {

    @Autowired
    UserChanges userChanges;
    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    UserSettingsService settings;
    @Autowired
    TransactionTemplate transactions;
    @Autowired
    CountedSql.Counter sql;

    private Account account;
    private UUID userId;

    @BeforeEach
    void anApprovedUser() {
        UsersProbe.keepAgain(userChanges);
        account = Account.google(UUID.randomUUID().toString(), "kept-" + UUID.randomUUID() + "@example.com", true,
                "Kept");
        users.signedIn(account, null);
        AppUser user = users.userOf(account).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        repository.save(user);
        userId = user.getId();
    }

    /** Every question a request and a socket's frame ask. */
    private void asked() {
        assertThat(users.signInOf(account).role()).isEqualTo(ServerRole.USER);
        assertThat(users.roleOf(account)).isEqualTo(ServerRole.USER);
        assertThat(users.userOf(account)).map(AppUser::getId).contains(userId);
        assertThat(users.timesBlocked(Set.of(userId))).containsEntry(userId, 0);
        assertThat(users.isBlocked(userId)).isFalse();
        assertThat(users.isAdmin(userId)).isFalse();
        assertThat(users.adminsAmong(List.of(userId))).isEmpty();
        assertThat(users.displayNameOf(userId)).isPresent();
        assertThat(users.chatsForOutages()).doesNotContainKey(userId);
        assertThat(users.onTelegram(userId).chat()).isNull();
    }

    /** Asked while the database is away: so with no statement, once the users are kept. */
    @Test
    void whichAdminsAreToldOnTelegramIsKnownWithoutTheDatabase() {
        String chat = String.valueOf(System.nanoTime());
        users.signedIn(new Account(SignInProvider.TELEGRAM, chat, null, false, "Kept"), userId);
        AppUser user = repository.findById(userId).orElseThrow();
        user.setAdmin(true);
        repository.save(user);
        assertThat(users.isAdmin(userId)).isTrue();
        sql.clear();

        assertThat(users.chatsForOutages()).containsEntry(userId, chat);
        assertThat(users.onTelegram(userId)).isEqualTo(new Users.OnTelegram(chat, true));
        assertThat(sql.statements()).isEmpty();
        assertThat(sql.connections()).isZero();

        settings.saveOutageMessages(userId, false);

        assertThat(users.chatsForOutages()).doesNotContainKey(userId);
        assertThat(users.onTelegram(userId)).isEqualTo(new Users.OnTelegram(chat, false));
    }

    /** The test message shows whether the others arrive only when it goes where they do. */
    @Test
    void anAdminWithSeveralTelegramAccountsIsWrittenToAtTheFirst() {
        String first = String.valueOf(System.nanoTime());
        users.signedIn(new Account(SignInProvider.TELEGRAM, first, null, false, "Kept"), userId);
        for (int i = 1; i <= 3; i++) {
            users.signedIn(new Account(SignInProvider.TELEGRAM, first + i, null, false, "Kept"), userId);
        }
        AppUser user = repository.findById(userId).orElseThrow();
        user.setAdmin(true);
        repository.save(user);

        assertThat(users.chatsForOutages()).containsEntry(userId, first);
        assertThat(users.onTelegram(userId).chat()).isEqualTo(first);
    }

    @Test
    void theQuestionsOfEveryRequestSendNoStatement_andTakeNoConnection() {
        sql.clear();

        asked();

        assertThat(sql.statements()).isEmpty();
        assertThat(sql.connections()).isZero();
    }

    @Test
    void aBlockActsOnTheNextQuestion_andSoDoesLettingThemBackIn() {
        asked();
        Users.Actor admin = new Users.Actor(ServerRole.SUPERADMIN, UUID.randomUUID());

        users.update(admin, userId, new UpdateUserRequest(UserStatus.BLOCKED, null, null, null));

        assertThat(users.roleOf(account)).isEqualTo(ServerRole.BLOCKED);
        assertThat(users.signInOf(account).user()).isNull();
        assertThat(users.isBlocked(userId)).isTrue();
        assertThat(users.timesBlocked(Set.of(userId))).containsEntry(userId, Users.NEVER_COUNTS);

        users.update(admin, userId, new UpdateUserRequest(UserStatus.APPROVED, null, null, null));

        assertThat(users.roleOf(account)).isEqualTo(ServerRole.USER);
        assertThat(users.timesBlocked(Set.of(userId))).containsEntry(userId, 1);
    }

    /** A user changed by an entity that was only read and changed, with no save: Hibernate writes it as it commits. */
    @Test
    void settingsSavedByChangingTheUserAsReadAreSeenToo() {
        asked();

        settings.save(userId, new UserSettingsChange(List.of(BoardTool.values()[0].name())));

        assertThat(users.userOf(account).orElseThrow().getSettings().newCampaignTools())
                .containsExactly(BoardTool.values()[0]);
    }

    @Test
    void aDeletedUserIsGoneAtTheNextQuestion() {
        asked();

        assertThat(users.delete(userId, startedDeletion())).isTrue();

        assertThat(users.userOf(account)).isEmpty();
        assertThat(users.roleOf(account)).isEqualTo(ServerRole.PENDING);
        assertThat(users.timesBlocked(Set.of(userId))).isEmpty();
        assertThat(users.displayNameOf(userId)).isEmpty();
    }

    /** The first step of the user's deletion of their own account. */
    private Users.DeletionStarted startedDeletion() {
        return users.startDeletion(new Users.Actor(ServerRole.USER, userId), userId, true);
    }

    /** The first step's block acts on the next question, and so does letting them back in when a later one fails. */
    @Test
    void aUserIsBlockedForAsLongAsTheirAccountIsBeingDeleted() {
        asked();
        users.requireMayReceive(userId);

        Users.DeletionStarted started = startedDeletion();

        assertThat(users.roleOf(account)).isEqualTo(ServerRole.BLOCKED);
        assertThat(users.signInOf(account).user()).isNull();
        assertThat(users.timesBlocked(Set.of(userId))).containsEntry(userId, Users.NEVER_COUNTS);
        refused(() -> users.requireMayReceive(userId), HttpStatus.CONFLICT, "being deleted");

        users.deletionFailed(userId, started);

        assertThat(users.roleOf(account)).isEqualTo(ServerRole.USER);
        assertThat(users.timesBlocked(Set.of(userId))).as("the logins from before stay ended")
                .containsEntry(userId, 1);
        users.requireMayReceive(userId);
    }

    /** What is given to a user is saved in the same transaction: a block meanwhile is told there too. */
    @Test
    void whoMayReceiveIsAskedAnewInATransactionThatBeganBeforeTheBlock() {
        asked();

        transactions.executeWithoutResult(transaction -> {
            transaction.setRollbackOnly(); // as a refusal does
            assertThat(users.isBlocked(userId)).isFalse();
            CompletableFuture.runAsync(this::startedDeletion).join();

            refused(() -> users.requireMayReceive(userId), HttpStatus.CONFLICT, "being deleted");
        });
    }

    /** Not yet committed, the change is not what others are answered; and it is not answered from what is kept. */
    @Test
    void whileAUserIsBeingChangedTheDatabaseIsAsked_byEverybody() {
        asked();

        transactions.executeWithoutResult(_ -> {
            AppUser user = repository.findById(userId).orElseThrow();
            user.setAdmin(true);
            repository.saveAndFlush(user);
            sql.clear();

            ServerRole another = CompletableFuture.supplyAsync(() -> users.roleOf(account)).join();

            assertThat(another).as("as committed").isEqualTo(ServerRole.USER);
            assertThat(sql.statements()).as("asked of the database").isNotEmpty();
            assertThat(users.roleOf(account)).as("the transaction's own change").isEqualTo(ServerRole.ADMIN);
        });

        assertThat(users.roleOf(account)).isEqualTo(ServerRole.ADMIN);
        sql.clear();
        assertThat(users.isAdmin(userId)).isTrue();
        assertThat(sql.statements()).as("kept again").isEmpty();
    }

    @Test
    void aChangeThatIsRolledBackChangesNoAnswer() {
        asked();

        transactions.executeWithoutResult(transaction -> {
            AppUser user = repository.findById(userId).orElseThrow();
            user.setStatus(UserStatus.BLOCKED);
            repository.saveAndFlush(user);
            transaction.setRollbackOnly();
        });

        asked();
        assertThat(UsersProbe.kept(userChanges)).as("the database is asked for a while").isFalse();
    }

    /** The user handed out is the caller's own: changing it changes nothing kept, and saving it changes the stored. */
    @Test
    void theUserHandedOutIsACopy_whichIsSavedAsAChangeOfTheStoredUser() {
        AppUser mine = users.userOf(account).orElseThrow();
        mine.setAdmin(true);

        assertThat(users.isAdmin(userId)).as("not saved").isFalse();
        assertThat(users.userOf(account).orElseThrow()).isNotSameAs(mine);
        long before = repository.count();
        repository.save(mine);

        assertThat(repository.count()).isEqualTo(before);
        assertThat(users.isAdmin(userId)).isTrue();
    }

    /** A new way to sign in for the same user, and one taken away by a block. */
    @Test
    void waysToSignInAreSeenAsTheyComeAndGo() {
        Account second = new Account(se.eris.rrpg.remoterpg.domain.SignInProvider.DISCORD,
                UUID.randomUUID().toString(), account.email(), true, "Kept");
        assertThat(users.roleOf(second)).isEqualTo(ServerRole.PENDING);

        users.signedIn(second, null);

        assertThat(users.userOf(second)).map(AppUser::getId).contains(userId);
        users.update(new Users.Actor(ServerRole.SUPERADMIN, UUID.randomUUID()), userId,
                new UpdateUserRequest(UserStatus.BLOCKED, null, null, null));
        assertThat(identities.findByUserIdIn(List.of(userId))).hasSize(1);
        assertThat(users.roleOf(second)).as("taken away with the block").isEqualTo(ServerRole.PENDING);
        assertThat(users.roleOf(account)).isEqualTo(ServerRole.BLOCKED);
    }

    /** Another user, with the account they sign in with. */
    private UUID anotherUser(Account theirs) {
        users.signedIn(theirs, null);
        return users.signInOf(theirs).user().getId();
    }

    private static Account someAccount() {
        return Account.google(UUID.randomUUID().toString(), "kept-" + UUID.randomUUID() + "@example.com", true,
                "K" + UUID.randomUUID().toString().substring(0, 20));
    }

    private void saveSettings(UUID id, int tool) {
        settings.save(id, new UserSettingsChange(List.of(BoardTool.values()[tool].name())));
    }

    /** What is kept is what a read of all users gives. */
    private void keptIsWhatIsStored() {
        UsersProbe.keepAgain(userChanges);
        users.isBlocked(userId); // has them read, those that were still to be
        assertThat(UsersProbe.keptRows(userChanges)).isNotNull()
                .isEqualTo(transactions.execute(_ -> UsersProbe.rows(repository.findAll(), identities.findAll())));
    }

    @Test
    void aSaveHasTheOneUserReadAgain_notAll() {
        asked();
        sql.clear();

        saveSettings(userId, 0);

        assertThat(sql.statements())
                .filteredOn(statement -> statement.matches("(?s)select.* from (app_user|user_identity).*"))
                .isNotEmpty().allMatch(statement -> statement.contains(" where "));
        assertThat(UsersProbe.kept(userChanges)).isTrue();
        keptIsWhatIsStored();
    }

    @Test
    void aWayToSignInThatMovesToAnotherUserSignsThemInAtTheNextQuestion() {
        UUID other = anotherUser(someAccount());
        asked();

        transactions.executeWithoutResult(_ -> identities
                .findByProviderAndSubject(account.provider(), account.subject()).orElseThrow().setUserId(other));

        assertThat(users.signInOf(account).user().getId()).isEqualTo(other);
        assertThat(UsersProbe.kept(userChanges)).isTrue();
        keptIsWhatIsStored();
        transactions.executeWithoutResult(_ -> identities.delete(
                identities.findByProviderAndSubject(account.provider(), account.subject()).orElseThrow()));
        assertThat(users.userOf(account)).isEmpty();
        keptIsWhatIsStored();
    }

    /** The other's saves have only the other read again; the admin is among those changed all the same. */
    @Test
    void anAdminMarkTakenAwayIsSeenWhileAnotherSavesOverAndOver() throws InterruptedException {
        UUID other = anotherUser(someAccount());
        Users.Actor superadmin = new Users.Actor(ServerRole.SUPERADMIN, UUID.randomUUID());
        AtomicBoolean stop = new AtomicBoolean();
        AtomicInteger saves = new AtomicInteger();
        Thread saving = Thread.ofVirtual().start(() -> {
            while (!stop.get()) {
                saveSettings(other, saves.incrementAndGet() % 2);
            }
        });
        try {
            for (int i = 0; i < 40; i++) {
                users.update(superadmin, userId, new UpdateUserRequest(null, i % 2 == 0, null, null));
                for (int n = 0; n < 5; n++) {
                    assertThat(users.isAdmin(userId)).isEqualTo(i % 2 == 0);
                }
            }
        } finally {
            stop.set(true);
            saving.join();
        }
        assertThat(saves).hasPositiveValue();
        keptIsWhatIsStored();
    }

    /** Settings, blocks, sign-ins, new users, deleted ones and changes rolled back, from several threads at once. */
    @Test
    void afterManyChangesAtOnceWhatIsKeptIsWhatIsStored() throws InterruptedException {
        Users.Actor superadmin = new Users.Actor(ServerRole.SUPERADMIN, UUID.randomUUID());
        List<Account> accounts = Stream.generate(UserDirectoryTests::someAccount).limit(6).toList();
        List<UUID> ids = accounts.stream().map(this::anotherUser).toList();
        Queue<Throwable> failed = new ConcurrentLinkedQueue<>();
        for (int round = 0; round < 4; round++) {
            List<Thread> threads = new ArrayList<>();
            for (int thread = 0; thread < 6; thread++) {
                Random random = new Random(100L * round + thread);
                threads.add(Thread.ofVirtual().start(() -> {
                    for (int i = 0; i < 15; i++) {
                        int one = random.nextInt(ids.size());
                        UUID id = ids.get(one);
                        try {
                            switch (random.nextInt(6)) {
                                case 0 -> users.update(superadmin, id,
                                        new UpdateUserRequest(UserStatus.BLOCKED, null, null, null));
                                case 1 -> users.update(superadmin, id,
                                        new UpdateUserRequest(UserStatus.APPROVED, random.nextBoolean(), null, null));
                                case 2 -> users.signedIn(accounts.get(one), null);
                                case 3 -> {
                                    UUID gone = anotherUser(someAccount());
                                    users.delete(gone, users.startDeletion(new Users.Actor(ServerRole.USER, gone),
                                            gone, true));
                                }
                                case 4 -> {
                                    transactions.executeWithoutResult(transaction -> {
                                        AppUser user = repository.findLockedById(id).orElseThrow();
                                        user.setAdmin(!user.isAdmin());
                                        repository.saveAndFlush(user);
                                        transaction.setRollbackOnly();
                                    });
                                    UsersProbe.keepAgain(userChanges); // it was rolled back for sure
                                }
                                default -> saveSettings(id, random.nextInt(2));
                            }
                            users.timesBlocked(ids);
                        } catch (OAuth2AuthenticationException blocked) {
                            // a sign-in of one who is blocked just then
                        } catch (Throwable e) {
                            failed.add(e);
                        }
                    }
                }));
            }
            for (Thread thread : threads) {
                thread.join();
            }
            assertThat(failed).isEmpty();
            keptIsWhatIsStored();
        }
    }
}
