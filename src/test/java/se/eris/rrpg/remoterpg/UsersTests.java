package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.Account;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Signing in with Google, and what each user may do on the server (see AccessControl.md).
 * <p>
 * A context and database of its own, not the shared one ({@link ApplicationTest}): it has superadmins of its
 * own, as the tests sign them in and change what they may do.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "rrpg.auth.superadmins=Boss@example.com, other.boss@example.com")
class UsersTests {

    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    SessionService sessions;
    @Autowired
    GameSessionRepository campaigns;

    private static Account account(String email) {
        return Account.google(UUID.randomUUID().toString(), email, true, "Someone");
    }

    private AppUser stored(Account account) {
        return identities.findByProviderAndSubject(account.provider(), account.subject())
                .flatMap(identity -> repository.findById(identity.getUserId()))
                .orElseThrow();
    }

    @Test
    void aNewUserWaitsForApproval() {
        Account account = account("new@example.com");

        assertThat(users.signedIn(account, null)).isEqualTo(ServerRole.PENDING);
        assertThat(stored(account).getStatus()).isEqualTo(UserStatus.PENDING);
        assertThat(users.roleOf(account).canHost()).isFalse();
    }

    @Test
    void aSuperadminFromTheConfigurationIsApprovedAtOnce() {
        Account boss = Account.google(UUID.randomUUID().toString(), "boss@EXAMPLE.com ", true, "Boss");

        assertThat(users.signedIn(boss, null)).isEqualTo(ServerRole.SUPERADMIN);
        assertThat(stored(boss).getStatus()).isEqualTo(UserStatus.APPROVED);
        assertThat(stored(boss).getEmail()).isEqualTo("boss@example.com");
    }

    @Test
    void aSuperadminsEmailCountsOnlyWhenGoogleHasVerifiedIt() {
        Account claimed = Account.google(UUID.randomUUID().toString(), "boss@example.com", false, "Not boss");

        assertThat(users.signedIn(claimed, null)).isEqualTo(ServerRole.PENDING);
    }

    @Test
    void aSuperadminCannotBeBlockedThroughTheDatabase() {
        Account boss = account("other.boss@example.com");
        users.signedIn(boss, null);
        AppUser user = stored(boss);
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);

        assertThat(users.roleOf(boss)).isEqualTo(ServerRole.SUPERADMIN);
    }

    @Test
    void approvingBlockingAndMakingAdminTakeEffectAtOnce() {
        Account account = account("player@example.com");
        users.signedIn(account, null);

        AppUser user = stored(account);
        user.setStatus(UserStatus.APPROVED);
        repository.save(user);
        assertThat(users.roleOf(account)).isEqualTo(ServerRole.USER);
        assertThat(users.roleOf(account).canHost()).isTrue();

        user.setAdmin(true);
        repository.save(user);
        assertThat(users.roleOf(account)).isEqualTo(ServerRole.ADMIN);

        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);
        assertThat(users.roleOf(account)).isEqualTo(ServerRole.BLOCKED);
        // Signing in again does not unblock.
        assertThat(users.signedIn(account, null)).isEqualTo(ServerRole.BLOCKED);
    }

    @Test
    void aUserIsKnownByTheirAccount_evenWhenTheirEmailChanges() {
        Account before = account("old@example.com");
        users.signedIn(before, null);
        AppUser user = stored(before);
        user.setStatus(UserStatus.APPROVED);
        repository.save(user);

        Account after = Account.google(before.subject(), "new.address@example.com", true, "Renamed");
        assertThat(users.signedIn(after, null)).isEqualTo(ServerRole.USER);
        assertThat(stored(after).getEmail()).isEqualTo("new.address@example.com");
        assertThat(stored(after).getName()).isEqualTo("Renamed");
    }

    /**
     * One without an owner waits until an admin gives it to somebody: signing in takes none, not the first one's
     * either.
     */
    @Test
    void aSuperadminsSignInGivesThemNoCampaign() {
        SessionInfo old = sessions.create(new CreateSessionRequest("Nobody's", "GM"), null);
        Account second = account("other.boss@example.com");
        users.signedIn(second, null);
        assertThat(campaigns.findById(old.sessionId()).orElseThrow().getOwnerUserId()).isNull();

        Account first = account("boss@example.com");
        users.signedIn(first, null);

        assertThat(campaigns.findById(old.sessionId()).orElseThrow().getOwnerUserId()).isNull();
    }

    @Test
    void aBlockedUserHasNoUser() {
        Account account = account("blocked@example.com");
        users.signedIn(account, null);
        AppUser user = stored(account);
        assertThat(users.userOf(account)).map(AppUser::getId).contains(user.getId());
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);

        assertThat(users.userOf(account)).isEmpty();
    }

    @Test
    void aBlockedUserIsBlocked_butNeverASuperadmin() {
        Account account = account("to-block@example.com");
        users.signedIn(account, null);
        AppUser user = stored(account);
        assertThat(users.isBlocked(user.getId())).isFalse();
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);
        assertThat(users.isBlocked(user.getId())).isTrue();

        Account boss = account("boss@example.com");
        users.signedIn(boss, null);
        AppUser bossUser = stored(boss);
        bossUser.setStatus(UserStatus.BLOCKED);
        repository.save(bossUser);
        assertThat(users.isBlocked(bossUser.getId())).isFalse();
    }

    @Test
    void someoneWhoNeverSignedInIsPending() {
        assertThat(users.roleOf(account("stranger@example.com"))).isEqualTo(ServerRole.PENDING);
    }
}
