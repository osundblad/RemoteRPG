package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.AdminUserDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.service.DisplayNameKeyCheck;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.Actor;
import se.eris.rrpg.remoterpg.service.Users.Account;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What admins and superadmins may do to users, and giving campaigns to another owner (see AccessControl.md). */
@ApplicationTest
class AdminUsersTests {

    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    SessionService sessions;
    @Autowired
    PlatformTransactionManager transactions;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    DisplayNameKeyCheck keyCheck;

    AppUser pending;
    AppUser approved;
    AppUser admin;
    AppUser root;
    Actor asAdmin;
    Actor asSuperadmin;

    private AppUser user(String email, UserStatus status, boolean isAdmin) {
        AppUser user = new AppUser(email, email, "User " + UUID.randomUUID().toString().substring(0, 8));
        user.setStatus(status);
        user.setAdmin(isAdmin);
        return repository.save(user);
    }

    @BeforeEach
    void setUp() {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        pending = user("pending-" + tag + "@example.com", UserStatus.PENDING, false);
        approved = user("approved-" + tag + "@example.com", UserStatus.APPROVED, false);
        admin = user("admin-" + tag + "@example.com", UserStatus.APPROVED, true);
        root = user("root@example.com", UserStatus.APPROVED, false);
        asAdmin = new Actor(ServerRole.ADMIN, admin.getId());
        asSuperadmin = new Actor(ServerRole.SUPERADMIN, root.getId());
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    private UserStatus statusOf(AppUser user) {
        return repository.findById(user.getId()).orElseThrow().getStatus();
    }

    @Test
    void onlyAdminsSeeTheUsers_thoseWaitingFirst() {
        assertThat(users.list(asAdmin)).first().extracting(AdminUserDto::status).isEqualTo(UserStatus.PENDING);
        assertThat(users.list(asAdmin)).filteredOn(u -> u.id().equals(root.getId()))
                .singleElement().extracting(AdminUserDto::superadmin).isEqualTo(true);
        assertThatThrownBy(() -> users.list(new Actor(ServerRole.USER, approved.getId())))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void aUserThereIsNoneOfIsNotFound() {
        UUID nobody = UUID.randomUUID();

        Refusals.refused(() -> users.update(asAdmin, nobody, Dtos.updateUser(UserStatus.APPROVED, null)),
                HttpStatus.NOT_FOUND, "No such user");
        Refusals.refused(() -> users.setDisplayName(asAdmin, nobody, "Nobody"), HttpStatus.NOT_FOUND,
                "No such user");
        Refusals.refused(() -> users.requireMayDelete(asAdmin, nobody, false), HttpStatus.NOT_FOUND,
                "No such user");
    }

    @Test
    void anAdminApprovesBlocksAndUnblocks() {
        users.update(asAdmin, pending.getId(), Dtos.updateUser(UserStatus.APPROVED, null));
        assertThat(statusOf(pending)).isEqualTo(UserStatus.APPROVED);

        users.update(asAdmin, approved.getId(), Dtos.updateUser(UserStatus.BLOCKED, null));
        assertThat(statusOf(approved)).isEqualTo(UserStatus.BLOCKED);
        users.update(asAdmin, approved.getId(), Dtos.updateUser(UserStatus.APPROVED, null));
        assertThat(statusOf(approved)).isEqualTo(UserStatus.APPROVED);
    }

    /** Two admins at once: one blocks a user whom the other's list still shows as waiting, and then approves. */
    @Test
    void aListThatIsOutOfDateLetsInNobodyBlockedMeanwhile() {
        users.update(asAdmin, pending.getId(), Dtos.changeStatus(UserStatus.PENDING, UserStatus.BLOCKED));

        Refusals.refused(() -> users.update(asAdmin, pending.getId(),
                        Dtos.changeStatus(UserStatus.PENDING, UserStatus.APPROVED)),
                HttpStatus.CONFLICT, pending.getDisplayName() + " has been blocked meanwhile, and stays blocked");
        assertThat(statusOf(pending)).isEqualTo(UserStatus.BLOCKED);

        // Seen as blocked, they can be let back in; and it is no conflict that another admin already did
        users.update(asAdmin, pending.getId(), Dtos.changeStatus(UserStatus.BLOCKED, UserStatus.APPROVED));
        users.update(asAdmin, pending.getId(), Dtos.changeStatus(UserStatus.BLOCKED, UserStatus.APPROVED));
        assertThat(statusOf(pending)).isEqualTo(UserStatus.APPROVED);

        Refusals.refused(() -> users.update(asAdmin, pending.getId(),
                        Dtos.changeStatus(UserStatus.BLOCKED, UserStatus.PENDING)),
                HttpStatus.CONFLICT, "The status of " + pending.getDisplayName() + " has changed meanwhile");
    }

    /**
     * A block keeps the user's first way to sign in and its verified email: a way added later, and its email, through
     * which a new way to sign in would become theirs, are theirs no more once they are let back in.
     */
    @Test
    void aBlockKeepsOnlyTheFirstWayToSignIn_andItsEmail() {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Account first = Account.google("first-" + tag, "kim-" + tag + "@example.com", true, "Kim");
        users.signedIn(first, null);
        AppUser kim = userOf(first);
        users.update(asAdmin, kim.getId(), Dtos.updateUser(UserStatus.APPROVED, null));
        Account added = Account.google("added-" + tag, "other-" + tag + "@example.com", true, "Other");
        users.signedIn(added, kim.getId());
        assertThat(userOf(added).getId()).isEqualTo(kim.getId());
        assertThat(repository.findById(kim.getId()).orElseThrow().getEmail()).isEqualTo("other-" + tag + "@example.com");

        users.update(asAdmin, kim.getId(), Dtos.updateUser(UserStatus.BLOCKED, null));

        assertThat(identities.findByUserIdIn(List.of(kim.getId()))).extracting(UserIdentity::getSubject)
                .containsExactly("first-" + tag);
        assertThat(repository.findById(kim.getId()).orElseThrow().getEmail()).isEqualTo("kim-" + tag + "@example.com");

        users.update(asAdmin, kim.getId(), Dtos.updateUser(UserStatus.APPROVED, null));
        Account sameEmail = Account.google("new-" + tag, "other-" + tag + "@example.com", true, "Other");
        assertThat(users.signedIn(sameEmail, null)).as("a new way with the email of the one removed")
                .isEqualTo(ServerRole.PENDING);
        assertThat(userOf(sameEmail).getId()).isNotEqualTo(kim.getId());
        assertThat(users.signedIn(added, null)).isEqualTo(ServerRole.PENDING);
        assertThat(userOf(added).getId()).isNotEqualTo(kim.getId());
        assertThat(users.signedIn(first, null)).isEqualTo(ServerRole.USER);
        assertThat(userOf(first).getId()).isEqualTo(kim.getId());
    }

    /** A first way that gave no verified email leaves the blocked user with none. */
    @Test
    void aBlockLeavesNoEmailWhenTheFirstWayGaveNoVerifiedOne() {
        UserIdentity first = new UserIdentity(approved.getId(), SignInProvider.GOOGLE, "g-" + UUID.randomUUID());
        first.setEmail("unverified-" + approved.getEmail());
        first.setCreatedAt(Instant.now().minusSeconds(60));
        identities.save(first);
        UserIdentity later = new UserIdentity(approved.getId(), SignInProvider.GOOGLE, "g-" + UUID.randomUUID());
        later.setEmail(approved.getEmail());
        later.setEmailVerified(true);
        identities.save(later);

        users.update(asAdmin, approved.getId(), Dtos.updateUser(UserStatus.BLOCKED, null));

        assertThat(identities.findByUserIdIn(List.of(approved.getId()))).extracting(UserIdentity::getId)
                .containsExactly(first.getId());
        assertThat(repository.findById(approved.getId()).orElseThrow().getEmail()).isNull();
    }

    /** Unblocking, or a change of anything but the status, keeps every way to sign in. */
    @Test
    void onlyABlockRemovesWaysToSignIn() {
        UserIdentity one = new UserIdentity(approved.getId(), SignInProvider.TELEGRAM, "t-" + UUID.randomUUID());
        one.setCreatedAt(Instant.now().minusSeconds(60));
        identities.save(one);
        UserIdentity two = identities.save(new UserIdentity(approved.getId(), SignInProvider.TELEGRAM,
                "t-" + UUID.randomUUID()));

        users.update(asAdmin, approved.getId(), Dtos.updateUser(UserStatus.PENDING, null));
        users.update(asAdmin, approved.getId(), Dtos.updateUser(UserStatus.APPROVED, null));

        assertThat(identities.findByUserIdIn(List.of(approved.getId()))).extracting(UserIdentity::getId)
                .containsExactlyInAnyOrder(one.getId(), two.getId());
        assertThat(repository.findById(approved.getId()).orElseThrow().getEmail()).isEqualTo(approved.getEmail());
    }

    private AppUser userOf(Account account) {
        return identities.findByProviderAndSubject(account.provider(), account.subject())
                .flatMap(identity -> repository.findById(identity.getUserId())).orElseThrow();
    }

    /**
     * A sign-in with a way added to the account, made at the moment the account is blocked, waits for the block: the
     * way is gone once the block is made, and the email it gave does not come back. A row lock forces the order that
     * a sign-in at that moment would hit by chance.
     */
    @Test
    void aSignInAtTheMomentOfABlockLeavesTheBlockWhole() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Account first = Account.google("first-" + tag, "kim-" + tag + "@example.com", true, "Kim");
        users.signedIn(first, null);
        UUID kim = userOf(first).getId();
        users.update(asAdmin, kim, Dtos.updateUser(UserStatus.APPROVED, null));
        Account added = Account.google("added-" + tag, "other-" + tag + "@example.com", true, "Other");
        users.signedIn(added, kim);
        users.signedIn(first, null); // the user's email is the first way's: a sign-in with the other would change it

        CompletableFuture<ServerRole> signingIn = duringABlockOf(kim, () -> users.signedIn(added, null));

        assertThat(signingIn.get(10, TimeUnit.SECONDS)).isEqualTo(ServerRole.PENDING);
        assertThat(identities.findByUserIdIn(List.of(kim))).extracting(UserIdentity::getSubject)
                .containsExactly("first-" + tag);
        assertThat(repository.findById(kim).orElseThrow().getEmail()).isEqualTo("kim-" + tag + "@example.com");
        assertThat(userOf(added).getId()).isNotEqualTo(kim);
    }

    /** A way to sign in added at the moment the account is blocked is an account of its own. */
    @Test
    void aWayToSignInAddedAtTheMomentOfABlockIsNotTheirs() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Account first = Account.google("first-" + tag, "kim-" + tag + "@example.com", true, "Kim");
        users.signedIn(first, null);
        UUID kim = userOf(first).getId();
        users.update(asAdmin, kim, Dtos.updateUser(UserStatus.APPROVED, null));
        Account added = Account.google("added-" + tag, "other-" + tag + "@example.com", true, "Other");

        CompletableFuture<ServerRole> signingIn = duringABlockOf(kim, () -> users.signedIn(added, kim));

        assertThat(signingIn.get(10, TimeUnit.SECONDS)).isEqualTo(ServerRole.PENDING);
        assertThat(identities.findByUserIdIn(List.of(kim))).extracting(UserIdentity::getSubject)
                .containsExactly("first-" + tag);
        assertThat(userOf(added).getId()).isNotEqualTo(kim);
    }

    /**
     * A new way to sign in with the verified email of a way the block takes away, added at that moment by whoever is
     * signed in as the user, is an account of its own: the email is theirs no more, and a blocked user gets no new way.
     */
    @Test
    void aNewWayWithTheEmailOfOneTakenAwayAtTheMomentOfABlockIsNotTheirs() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Account first = Account.google("first-" + tag, "kim-" + tag + "@example.com", true, "Kim");
        users.signedIn(first, null);
        UUID kim = userOf(first).getId();
        users.update(asAdmin, kim, Dtos.updateUser(UserStatus.APPROVED, null));
        users.signedIn(Account.google("added-" + tag, "other-" + tag + "@example.com", true, "Other"), kim);
        Account sameEmail = new Account(SignInProvider.DISCORD, "new-" + tag, "other-" + tag + "@example.com", true,
                "Other");

        CompletableFuture<ServerRole> signingIn = duringABlockOf(kim, () -> users.signedIn(sameEmail, kim));

        assertThat(signingIn.get(10, TimeUnit.SECONDS)).isEqualTo(ServerRole.PENDING);
        assertThat(identities.findByUserIdIn(List.of(kim))).extracting(UserIdentity::getSubject)
                .containsExactly("first-" + tag);
        assertThat(userOf(sameEmail).getId()).isNotEqualTo(kim);
    }

    /**
     * A sign-in with a new way that has the verified email of the account's first way, made at the moment the account
     * is blocked, is the blocked user's: refused, as the block is made before it.
     */
    @Test
    void aNewWayWithTheFirstWaysEmailAtTheMomentOfABlockIsRefused() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Account first = Account.google("first-" + tag, "kim-" + tag + "@example.com", true, "Kim");
        users.signedIn(first, null);
        UUID kim = userOf(first).getId();
        users.update(asAdmin, kim, Dtos.updateUser(UserStatus.APPROVED, null));
        Account sameEmail = new Account(SignInProvider.DISCORD, "new-" + tag, "kim-" + tag + "@example.com", true,
                "Kim");

        CompletableFuture<ServerRole> signingIn = duringABlockOf(kim, () -> users.signedIn(sameEmail, null));

        assertThat(signingIn.get(10, TimeUnit.SECONDS)).isEqualTo(ServerRole.BLOCKED);
    }

    /** As one with the email of a user who has it from no way to sign in (from before there were any). */
    @Test
    void aNewWayWithTheUsersOwnEmailAtTheMomentOfABlockIsRefused() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Account sameEmail = new Account(SignInProvider.DISCORD, "new-" + tag, approved.getEmail(), true, "Kim");

        CompletableFuture<ServerRole> signingIn = duringABlockOf(approved.getId(),
                () -> users.signedIn(sameEmail, null));

        assertThat(signingIn.get(10, TimeUnit.SECONDS)).isEqualTo(ServerRole.BLOCKED);
    }

    /** One made at the moment the account is let back in counts, as that is made before it. */
    @Test
    void aNewWayWithTheFirstWaysEmailAtTheMomentOfAnUnblockCounts() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Account first = Account.google("first-" + tag, "kim-" + tag + "@example.com", true, "Kim");
        users.signedIn(first, null);
        UUID kim = userOf(first).getId();
        users.update(asAdmin, kim, Dtos.updateUser(UserStatus.BLOCKED, null));
        Account sameEmail = new Account(SignInProvider.DISCORD, "new-" + tag, "kim-" + tag + "@example.com", true,
                "Kim");

        CompletableFuture<ServerRole> signingIn = whileWaiting(
                () -> users.update(asAdmin, kim, Dtos.updateUser(UserStatus.APPROVED, null)),
                () -> users.signedIn(sameEmail, null), () -> {
                });

        assertThat(signingIn.get(10, TimeUnit.SECONDS)).isEqualTo(ServerRole.USER);
    }

    /** Of two renames of a user at once, by themselves and an admin, the later is made after the earlier, whole. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void aRenameAtTheMomentOfAnotherWaitsForIt_andTheNameIsTheUsersAlone(boolean firstByAnAdmin) throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Account way = Account.google("named-" + tag, "named-" + tag + "@example.com", true, "Kim " + tag);
        users.signedIn(way, null);
        UUID kim = userOf(way).getId();
        Actor self = new Actor(null, kim);
        String name = "KIM " + tag;

        CompletableFuture<AppUser> renaming = whileWaiting(
                () -> users.setDisplayName(firstByAnAdmin ? asAdmin : self, kim, "Robin " + tag),
                () -> users.setDisplayName(firstByAnAdmin ? self : asAdmin, kim, name), () -> {
                });

        assertThat(renaming.get(10, TimeUnit.SECONDS).getDisplayName()).isEqualTo(name);
        assertThat(repository.findById(kim).orElseThrow().getDisplayName()).isEqualTo(name);
        assertThat(keyCheck.staleKeys()).doesNotContain(kim);
        assertThatThrownBy(() -> users.setDisplayName(new Actor(null, approved.getId()), approved.getId(), name))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.CONFLICT));
    }

    /**
     * A rename that waits for what is being saved as the user's holds up no block of them. An admin's is made after it;
     * the user's own, once they are blocked, is not.
     */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void aUserIsBlockedAtOnceWhileARenameOfThemWaits(boolean renamedByAnAdmin) throws Exception {
        UUID kim = approved.getId();
        String before = approved.getDisplayName();
        String name = "Robin " + UUID.randomUUID().toString().substring(0, 8);

        CompletableFuture<Boolean> renaming = whileWaiting(() -> users.requireMayReceive(kim),
                () -> rename(renamedByAnAdmin, kim, name),
                // On a thread of its own: the rename may have the only one of the common pool
                () -> CompletableFuture.runAsync(
                        () -> users.update(asAdmin, kim, Dtos.updateUser(UserStatus.BLOCKED, null)),
                        block -> new Thread(block).start()).orTimeout(10, TimeUnit.SECONDS).join());

        if (renamedByAnAdmin) {
            assertThat(renaming.get(10, TimeUnit.SECONDS)).isTrue();
        } else {
            assertRefused(renaming, HttpStatus.FORBIDDEN);
        }
        AppUser after = repository.findById(kim).orElseThrow();
        assertThat(after.getStatus()).isEqualTo(UserStatus.BLOCKED);
        assertThat(after.getDisplayName()).isEqualTo(renamedByAnAdmin ? name : before);
    }

    /** A rename does not wait for long, as it keeps a connection meanwhile: it is refused, and can be tried again. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void aRenameWaitsOnlyShortly(boolean byAnAdmin) {
        UUID kim = approved.getId();
        String name = "Robin " + UUID.randomUUID().toString().substring(0, 8);
        List<CompletableFuture<Boolean>> started = new ArrayList<>();

        new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            users.requireMayReceive(kim);
            started.add(CompletableFuture.supplyAsync(() -> rename(byAnAdmin, kim, name)));
            assertRefused(started.getFirst(), HttpStatus.TOO_MANY_REQUESTS);
        });

        assertThat(repository.findById(kim).orElseThrow().getDisplayName()).isEqualTo(approved.getDisplayName());
        assertThat(rename(byAnAdmin, kim, name)).isTrue();
    }

    /** A name of one's own that is taken, or not allowed for anyone, is refused without waiting for anything. */
    @Test
    void anOwnNameThatIsTakenIsRefusedAtOnce() {
        UUID kim = approved.getId();

        new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            users.requireMayReceive(kim);
            // A wait would end in 429
            assertRefused(CompletableFuture.supplyAsync(() -> rename(false, kim, pending.getDisplayName())),
                    HttpStatus.CONFLICT);
            assertRefused(CompletableFuture.supplyAsync(() -> rename(false, kim, "Kim \u2714")),
                    HttpStatus.BAD_REQUEST);
        });
    }

    /** Who may not have a name like an admin's is told so whether or not an admin has it. */
    @Test
    void aNameLikeAnAdminsIsRefusedAlikeWhetherOrNotItIsTaken() {
        String taken = "Admin " + UUID.randomUUID().toString().substring(0, 8);
        users.setDisplayName(new Actor(null, admin.getId()), admin.getId(), taken);

        for (String name : List.of(taken, taken + "x")) {
            assertThatThrownBy(() -> rename(false, approved.getId(), name))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        }
    }

    private boolean rename(boolean byAnAdmin, UUID userId, String name) {
        if (byAnAdmin) {
            users.update(asAdmin, userId, new UpdateUserRequest(null, null, name, null));
        } else {
            users.setDisplayName(new Actor(null, userId), userId, name);
        }
        return true;
    }

    private static void assertRefused(CompletableFuture<?> work, HttpStatus expected) {
        assertThatThrownBy(() -> work.get(10, TimeUnit.SECONDS)).cause()
                .satisfies(e -> assertThat(status(e)).isEqualTo(expected));
    }

    /**
     * An account deleted at the moment its user signs in waits for the sign-in, which locks the user before it writes
     * their way to sign in: the deletion locks them first too, so neither waits for what the other holds.
     */
    @Test
    void anAccountDeletedAtTheMomentOfASignInWaitsForIt() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Account way = Account.google("first-" + tag, "kim-" + tag + "@example.com", true, "Kim");
        users.signedIn(way, null);
        UUID kim = userOf(way).getId();

        CompletableFuture<Boolean> deleting = whileWaiting(() -> repository.findLockedById(kim), () -> {
            users.delete(kim, users.startDeletion(asAdmin, kim, false));
            return true;
        }, () -> {
            UserIdentity written = identities.findByProviderAndSubject(SignInProvider.GOOGLE, "first-" + tag)
                    .orElseThrow();
            written.setName("Kim again");
            identities.saveAndFlush(written);
        });

        assertThat(deleting.get(10, TimeUnit.SECONDS)).isTrue();
        assertThat(repository.findById(kim)).isEmpty();
        assertThat(identities.findByProviderAndSubject(SignInProvider.GOOGLE, "first-" + tag)).isEmpty();
    }

    /**
     * While something is being made theirs (a campaign handed to them, a table project), the last step of a deletion
     * of the user waits, so that it finds it; a sign-in of theirs and the deletion's first step, which blocks them, do
     * not.
     */
    @Test
    void aDeletionsLastStepWaitsForWhatIsBeingMadeTheUsers_aSignInAndTheBlockDoNot() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Account way = Account.google("given-" + tag, "given-" + tag + "@example.com", true, "Kim");
        users.signedIn(way, null);
        UUID kim = userOf(way).getId();
        List<ServerRole> signedInAs = new ArrayList<>();
        List<Users.DeletionStarted> started = new ArrayList<>();

        CompletableFuture<Boolean> deleting = whileWaiting(() -> {
            users.requireMayReceive(kim);
            signedInAs.add(CompletableFuture.supplyAsync(() -> users.signedIn(way, null))
                    .orTimeout(10, TimeUnit.SECONDS).join());
            started.add(CompletableFuture.supplyAsync(() -> users.startDeletion(asAdmin, kim, false))
                    .orTimeout(10, TimeUnit.SECONDS).join());
        }, () -> users.delete(kim, started.getFirst()), () -> jdbc.update("insert into generator_project (id, owner,"
                + " owner_name, name, created_at, updated_at) values (?, ?, 'Kim', 'Late', now(), now())", UUID.randomUUID(), GeneratorOwner.ofUser(kim)));

        assertThat(signedInAs).containsExactly(ServerRole.PENDING);
        assertThat(deleting.get(10, TimeUnit.SECONDS)).as("deleted, though a table project came last").isFalse();
        assertThat(users.isBlocked(kim)).isTrue();
    }

    /**
     * Blocks the user in a transaction that stays open until {@code work}, started on a thread of its own, waits for a
     * lock; the work's result.
     */
    private <T> CompletableFuture<T> duringABlockOf(UUID userId, Supplier<T> work) {
        return whileWaiting(() -> users.update(asAdmin, userId, Dtos.updateUser(UserStatus.BLOCKED, null)), work,
                () -> {
                });
    }

    /**
     * Does {@code first} in a transaction that stays open until {@code work}, started on a thread of its own, waits for
     * a lock, and does {@code then} in it before it ends; the work's result.
     */
    private <T> CompletableFuture<T> whileWaiting(Runnable first, Supplier<T> work, Runnable then) {
        List<CompletableFuture<T>> started = new ArrayList<>();
        new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            first.run();
            started.add(CompletableFuture.supplyAsync(work));
            long until = System.nanoTime() + Duration.ofSeconds(10).toNanos();
            while (waitingForLocks() < 1) {
                assertThat(System.nanoTime()).as("the work waiting for the lock").isLessThan(until);
                Thread.onSpinWait();
            }
            then.run();
        });
        return started.getFirst();
    }

    /** How many database connections wait for a lock now. */
    private int waitingForLocks() {
        Integer count = jdbc.queryForObject("select count(*) from pg_stat_activity where wait_event_type = 'Lock'"
                + " and datname = current_database()", Integer.class);
        return count == null ? 0 : count;
    }

    @Test
    void onlyASuperadminMakesAdmins_orChangesThem() {
        assertThatThrownBy(() -> users.update(asAdmin, approved.getId(), Dtos.updateUser(null, true)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        AppUser otherAdmin = user("other-admin-" + UUID.randomUUID() + "@example.com", UserStatus.APPROVED, true);
        assertThatThrownBy(() -> users.update(asAdmin, otherAdmin.getId(),
                Dtos.updateUser(UserStatus.BLOCKED, null)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));

        assertThat(users.update(asSuperadmin, approved.getId(), Dtos.updateUser(null, true)).admin()).isTrue();
        assertThat(users.update(asSuperadmin, otherAdmin.getId(), Dtos.updateUser(null, false)).admin())
                .isFalse();
    }

    @Test
    void onlyAnApprovedUserCanBeAdmin_andABlockedAdminIsNoAdmin() {
        assertThatThrownBy(() -> users.update(asSuperadmin, pending.getId(), Dtos.updateUser(null, true)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));

        AdminUserDto blocked = users.update(asSuperadmin, admin.getId(),
                Dtos.updateUser(UserStatus.BLOCKED, null));
        assertThat(blocked.admin()).isFalse();
    }

    @Test
    void nobodyChangesASuperadminOrThemselves() {
        assertThatThrownBy(() -> users.update(asSuperadmin, root.getId(),
                Dtos.updateUser(UserStatus.BLOCKED, null)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        AppUser other = user("someone-" + UUID.randomUUID() + "@example.com", UserStatus.APPROVED, true);
        assertThatThrownBy(() -> users.update(new Actor(ServerRole.SUPERADMIN, other.getId()), other.getId(),
                Dtos.updateUser(UserStatus.BLOCKED, null)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void anApprovalTakesEffectAtOnce() {
        String sub = UUID.randomUUID().toString();
        identities.save(new UserIdentity(pending.getId(), SignInProvider.GOOGLE, sub));
        Account account = Account.google(sub, pending.getEmail(), true, "P");
        assertThat(users.roleOf(account)).isEqualTo(ServerRole.PENDING);

        users.update(asAdmin, pending.getId(), Dtos.updateUser(UserStatus.APPROVED, null));

        assertThat(users.roleOf(account).canHost()).isTrue();
    }

    @Test
    void aCampaignIsGivenToAnApprovedUser() {
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Handed over", "GM"), null);

        users.requireApproved(approved.getId());
        sessions.setOwner(campaign.sessionId(), approved.getId());

        assertThat(sessions.listAll(null, (_, _) -> false, (_, _) -> false)).filteredOn(s -> s.id()
                .equals(campaign.sessionId()))
                .singleElement().extracting(AdminSessionDto::ownerEmail).isEqualTo(approved.getEmail());
        for (UUID refused : List.of(pending.getId(), UUID.randomUUID())) {
            assertThatThrownBy(() -> users.requireApproved(refused))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }
    }

    /** A superadmin is let in whatever their status says, so a campaign can be given to them too. */
    @Test
    void theApprovedUsersAreThoseLetIn_byName() {
        AppUser blocked = user("blocked-" + UUID.randomUUID() + "@example.com", UserStatus.BLOCKED, false);
        root.setStatus(UserStatus.PENDING);
        repository.save(root);

        List<AdminUserDto> listed = users.approvedUsers();

        assertThat(listed).extracting(AdminUserDto::id).contains(approved.getId(), admin.getId(), root.getId())
                .doesNotContain(pending.getId(), blocked.getId());
        assertThat(listed).extracting(AdminUserDto::displayName).isSortedAccordingTo(String.CASE_INSENSITIVE_ORDER);
    }
}
