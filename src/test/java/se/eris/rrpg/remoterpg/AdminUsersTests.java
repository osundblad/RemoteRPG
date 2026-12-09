package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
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
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.Actor;
import se.eris.rrpg.remoterpg.service.Users.Account;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import java.util.UUID;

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
    void aCampaignIsGivenToAnApprovedUserByEmail() {
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Handed over", "GM"), null);
        ParticipantPrincipal gm = new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM);

        sessions.setOwner(campaign.sessionId(), users.approvedUserWithEmail(approved.getEmail().toUpperCase()).getId());

        assertThat(sessions.listAll((_, _) -> false)).filteredOn(s -> s.id().equals(campaign.sessionId()))
                .singleElement().extracting(AdminSessionDto::ownerEmail).isEqualTo(approved.getEmail());
        assertThatThrownBy(() -> users.approvedUserWithEmail(pending.getEmail()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
    }
}
