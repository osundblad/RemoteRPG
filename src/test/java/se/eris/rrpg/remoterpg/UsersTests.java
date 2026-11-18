package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.GoogleAccount;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Signing in with Google, and what each user may do on the server (see AccessControl.md). */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "rrpg.auth.superadmins=Boss@example.com, other.boss@example.com")
class UsersTests {

    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    SessionService sessions;
    @Autowired
    GameSessionRepository campaigns;

    private static GoogleAccount account(String email) {
        return new GoogleAccount(UUID.randomUUID().toString(), email, true, "Someone");
    }

    private AppUser stored(GoogleAccount account) {
        return repository.findByGoogleSub(account.sub()).orElseThrow();
    }

    @Test
    void aNewUserWaitsForApproval() {
        GoogleAccount account = account("new@example.com");

        assertThat(users.signedIn(account)).isEqualTo(ServerRole.PENDING);
        assertThat(stored(account).getStatus()).isEqualTo(UserStatus.PENDING);
        assertThat(users.roleOf(account).canHost()).isFalse();
    }

    @Test
    void aSuperadminFromTheConfigurationIsApprovedAtOnce() {
        GoogleAccount boss = new GoogleAccount(UUID.randomUUID().toString(), "boss@EXAMPLE.com ", true, "Boss");

        assertThat(users.signedIn(boss)).isEqualTo(ServerRole.SUPERADMIN);
        assertThat(stored(boss).getStatus()).isEqualTo(UserStatus.APPROVED);
        assertThat(stored(boss).getEmail()).isEqualTo("boss@example.com");
    }

    @Test
    void aSuperadminsEmailCountsOnlyWhenGoogleHasVerifiedIt() {
        GoogleAccount claimed = new GoogleAccount(UUID.randomUUID().toString(), "boss@example.com", false, "Not boss");

        assertThat(users.signedIn(claimed)).isEqualTo(ServerRole.PENDING);
    }

    @Test
    void aSuperadminCannotBeBlockedThroughTheDatabase() {
        GoogleAccount boss = account("other.boss@example.com");
        users.signedIn(boss);
        AppUser user = stored(boss);
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);

        assertThat(users.roleOf(boss)).isEqualTo(ServerRole.SUPERADMIN);
    }

    @Test
    void approvingBlockingAndMakingAdminTakeEffectAtOnce() {
        GoogleAccount account = account("player@example.com");
        users.signedIn(account);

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
        assertThat(users.signedIn(account)).isEqualTo(ServerRole.BLOCKED);
    }

    @Test
    void aUserIsKnownByTheirGoogleAccount_evenWhenTheirEmailChanges() {
        GoogleAccount before = account("old@example.com");
        users.signedIn(before);
        AppUser user = stored(before);
        user.setStatus(UserStatus.APPROVED);
        repository.save(user);

        GoogleAccount after = new GoogleAccount(before.sub(), "new.address@example.com", true, "Renamed");
        assertThat(users.signedIn(after)).isEqualTo(ServerRole.USER);
        assertThat(stored(after).getEmail()).isEqualTo("new.address@example.com");
        assertThat(stored(after).getName()).isEqualTo("Renamed");
    }

    @Test
    void theFirstSuperadminIsGivenTheCampaignsFromBeforeUserAccounts() {
        SessionInfo old = sessions.create(new CreateSessionRequest("From before accounts", "GM"));
        GoogleAccount second = account("other.boss@example.com");
        users.signedIn(second);
        assertThat(campaigns.findById(old.sessionId()).orElseThrow().getOwnerUserId()).isNull();

        GoogleAccount first = account("boss@example.com");
        users.signedIn(first);

        assertThat(campaigns.findById(old.sessionId()).orElseThrow().getOwnerUserId()).isEqualTo(stored(first).getId());
    }

    @Test
    void aBlockedUserHasNoUser() {
        GoogleAccount account = account("blocked@example.com");
        users.signedIn(account);
        AppUser user = stored(account);
        assertThat(users.userOf(account)).map(AppUser::getId).contains(user.getId());
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);

        assertThat(users.userOf(account)).isEmpty();
    }

    @Test
    void aBlockedUserIsBlocked_butNeverASuperadmin() {
        GoogleAccount account = account("to-block@example.com");
        users.signedIn(account);
        AppUser user = stored(account);
        assertThat(users.isBlocked(user.getId())).isFalse();
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);
        assertThat(users.isBlocked(user.getId())).isTrue();

        GoogleAccount boss = account("boss@example.com");
        users.signedIn(boss);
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
