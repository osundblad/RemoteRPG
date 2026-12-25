package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.BoardTool;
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

import java.util.List;
import java.util.Set;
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
}
