package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AdminUserDto;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.Account;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.InstanceOfAssertFactories.LIST;

/** Signing in with Google, Discord or Telegram, and when two of them are one person (see AccessControl.md). */
@ApplicationTest
class SignInMethodsTests {

    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;

    private static String unique(String name) {
        return name + "-" + UUID.randomUUID() + "@example.com";
    }

    private static Account google(String email) {
        return Account.google(UUID.randomUUID().toString(), email, true, "Google name");
    }

    /** The superadmin's Google account, the same in each test: a user has only so many ways to sign in. */
    private static final Account CHIEF = google("chief@example.com");

    private static Account discord(String email, boolean verified) {
        return new Account(SignInProvider.DISCORD, UUID.randomUUID().toString(), email, verified, "Discord name");
    }

    private static Account telegram(String name) {
        return new Account(SignInProvider.TELEGRAM, UUID.randomUUID().toString(), null, false, name);
    }

    private void remove(Account account) {
        identities.delete(identities.findByProviderAndSubject(account.provider(), account.subject()).orElseThrow());
    }

    private AppUser userOf(Account account) {
        return users.userOf(account).orElseThrow();
    }

    @Test
    void discordWithTheSameVerifiedEmailIsTheSameUser() {
        String email = unique("both");
        Account viaGoogle = google(email);
        users.signedIn(viaGoogle, null);

        Account viaDiscord = discord(email.toUpperCase(), true);
        users.signedIn(viaDiscord, null);

        assertThat(userOf(viaDiscord).getId()).isEqualTo(userOf(viaGoogle).getId());
        assertThat(identities.findByUserIdIn(List.of(userOf(viaGoogle).getId()))).hasSize(2);
    }

    @Test
    void anEmailWithAnotherLetterIsAnotherUsers() {
        String email = unique("viking");
        Account viaGoogle = google(email);
        users.signedIn(viaGoogle, null);

        Account other = discord(email.replace('k', '\u212a'), true);
        users.signedIn(other, null);

        assertThat(userOf(other).getId()).isNotEqualTo(userOf(viaGoogle).getId());
    }

    @Test
    void anUnverifiedEmailNeverJoinsSomeoneElse() {
        String email = unique("victim");
        Account viaGoogle = google(email);
        users.signedIn(viaGoogle, null);

        Account impostor = discord(email, false);
        users.signedIn(impostor, null);

        assertThat(userOf(impostor).getId()).isNotEqualTo(userOf(viaGoogle).getId());
        assertThat(userOf(impostor).getEmail()).isNull();
    }

    @Test
    void telegramIsANewPendingUserWithNoEmail_unlessSomeoneIsSignedInOnTheBrowser() {
        Account alone = telegram("Ann Andersson");
        assertThat(users.signedIn(alone, null)).isEqualTo(ServerRole.PENDING);
        assertThat(userOf(alone).getEmail()).isNull();
        assertThat(userOf(alone).getName()).isEqualTo("Ann Andersson");

        Account viaGoogle = google(unique("linker"));
        users.signedIn(viaGoogle, null);
        Account added = telegram("Linker");
        users.signedIn(added, userOf(viaGoogle).getId());
        assertThat(userOf(added).getId()).isEqualTo(userOf(viaGoogle).getId());
    }

    @Test
    void aSuperadminIsOneWhicheverWayTheySignIn() {
        Account viaDiscord = discord("Chief@Example.com", true);
        assertThat(users.signedIn(viaDiscord, null)).isEqualTo(ServerRole.SUPERADMIN);

        Account viaTelegram = telegram("Chief");
        users.signedIn(viaTelegram, userOf(viaDiscord).getId());
        assertThat(users.roleOf(viaTelegram)).isEqualTo(ServerRole.SUPERADMIN);

        // An unverified claim to the address is nothing.
        assertThat(users.signedIn(discord("chief@example.com", false), null)).isEqualTo(ServerRole.PENDING);
    }

    /**
     * A superadmin who last signed in another way, with an address of their own that is no superadmin's, is still one
     * for what may never be done to one: an admin can neither block nor delete them, and the Users page shows them as
     * one. (Each sign-in makes its verified email the user's.)
     */
    @Test
    void aSuperadminWhoLastSignedInWithAnotherAddressCannotBeBlockedNorDeleted() {
        Account viaGoogle = CHIEF;
        users.signedIn(viaGoogle, null);
        AppUser chief = userOf(viaGoogle);
        String elsewhere = unique("chief-elsewhere");
        Account another = discord(elsewhere, true);
        users.signedIn(another, chief.getId());
        try {
            assertThat(repository.findById(chief.getId()).orElseThrow().getEmail()).isEqualTo(elsewhere);
            Users.Actor admin = new Users.Actor(ServerRole.ADMIN, UUID.randomUUID());

            assertThatThrownBy(() -> users.update(admin, chief.getId(),
                    new UpdateUserRequest(UserStatus.BLOCKED, null, null, null)))
                    .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode())
                            .isEqualTo(HttpStatus.BAD_REQUEST));
            assertThatThrownBy(() -> users.requireMayDelete(admin, chief.getId(), false))
                    .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode())
                            .isEqualTo(HttpStatus.BAD_REQUEST));
            assertThat(users.list(admin)).filteredOn(user -> user.id().equals(chief.getId())).singleElement()
                    .extracting(AdminUserDto::superadmin).isEqualTo(true);
            assertThat(repository.findById(chief.getId()).orElseThrow().getStatus()).isEqualTo(UserStatus.APPROVED);
        } finally {
            users.signedIn(viaGoogle, null); // their address as before, for the other tests
            remove(another);
        }
    }

    /**
     * A superadmin whose status is stored as blocked (as one could be blocked before, by an admin, when they had last
     * signed in with another address) is let back in by any sign-in of theirs, also with that other address.
     */
    @Test
    void aSuperadminStoredAsBlockedIsLetBackInBySigningInAnyWay() {
        Account viaGoogle = CHIEF;
        users.signedIn(viaGoogle, null);
        AppUser chief = userOf(viaGoogle);
        Account elsewhere = discord(unique("chief-other"), true);
        users.signedIn(elsewhere, chief.getId());
        try {
            AppUser stored = repository.findById(chief.getId()).orElseThrow();
            stored.setStatus(UserStatus.BLOCKED);
            repository.save(stored);

            assertThat(users.record(elsewhere, null).role()).isNotEqualTo(ServerRole.BLOCKED);
            assertThat(repository.findById(chief.getId()).orElseThrow().getStatus()).isEqualTo(UserStatus.APPROVED);
        } finally {
            users.signedIn(viaGoogle, null); // their address and status as before, for the other tests
            remove(elsewhere);
        }
    }

    /**
     * A sign-in records how many times its user had been blocked, read with the status that let it in; each block
     * counts one more, and while the user is blocked no sign-in or login of theirs counts at all (see UserAccess).
     */
    @Test
    void eachBlockCountsOneMore_andASignInRecordsHowManyThereHaveBeen() {
        Account viaGoogle = google(unique("counted"));
        assertThat(users.record(viaGoogle, null)).returns(ServerRole.PENDING, Users.Recorded::role)
                .returns(0, Users.Recorded::timesBlocked);
        UUID id = userOf(viaGoogle).getId();
        Users.Actor admin = new Users.Actor(ServerRole.ADMIN, UUID.randomUUID());

        users.update(admin, id, new UpdateUserRequest(UserStatus.BLOCKED, null, null, null));
        assertThat(users.timesBlocked(List.of(id))).containsExactly(Map.entry(id, Users.NEVER_COUNTS));
        assertThat(users.record(viaGoogle, null).role()).isEqualTo(ServerRole.BLOCKED);

        users.update(admin, id, new UpdateUserRequest(UserStatus.APPROVED, null, null, null));
        assertThat(users.timesBlocked(List.of(id))).containsExactly(Map.entry(id, 1));
        assertThat(users.record(viaGoogle, null)).returns(ServerRole.USER, Users.Recorded::role)
                .returns(1, Users.Recorded::timesBlocked);

        users.update(admin, id, new UpdateUserRequest(UserStatus.BLOCKED, null, null, null));
        users.update(admin, id, new UpdateUserRequest(UserStatus.PENDING, null, null, null));
        assertThat(users.timesBlocked(List.of(id, UUID.randomUUID()))).containsExactly(Map.entry(id, 2));
        assertThat(users.timesBlocked(List.of())).isEmpty();
    }

    @Test
    void aBlockedUserIsBlockedWhicheverWayTheySignIn() {
        String email = unique("blocked");
        Account viaGoogle = google(email);
        users.signedIn(viaGoogle, null);
        AppUser user = userOf(viaGoogle);
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);

        assertThat(users.signedIn(discord(email, true), null)).isEqualTo(ServerRole.BLOCKED);
    }

    @Test
    void theUsersPageShowsHowEachSignsIn() {
        Account viaGoogle = google(unique("shown"));
        users.signedIn(viaGoogle, null);
        users.signedIn(telegram("Shown"), userOf(viaGoogle).getId());
        Account tgOnly = telegram("Only Telegram");
        users.signedIn(tgOnly, null);

        var list = users.list(new Users.Actor(ServerRole.SUPERADMIN, null));
        assertThat(list).filteredOn(u -> u.id().equals(userOf(viaGoogle).getId())).singleElement()
                .extracting(AdminUserDto::methods).asInstanceOf(LIST)
                .containsExactlyInAnyOrder("GOOGLE", "TELEGRAM");
        assertThat(list).filteredOn(u -> u.id().equals(userOf(tgOnly).getId())).singleElement()
                .satisfies(u -> {
                    assertThat(u.email()).isNull();
                    assertThat(u.name()).isEqualTo("Only Telegram");
                });
    }

    /** They could not be given one while it went by email. */
    @Test
    void someoneWithoutAnEmailCanBeGivenACampaign() {
        Account account = telegram("No email");
        users.signedIn(account, null);
        AppUser user = userOf(account);
        assertThat(users.approvedUsers()).extracting(AdminUserDto::id).as("waiting").doesNotContain(user.getId());

        user.setStatus(UserStatus.APPROVED);
        repository.save(user);

        assertThat(users.approvedUsers()).filteredOn(u -> u.id().equals(user.getId())).singleElement()
                .satisfies(u -> {
                    assertThat(u.email()).isNull();
                    assertThat(u.methods()).containsExactly("TELEGRAM");
                });
        assertThatCode(() -> users.requireApproved(user.getId())).doesNotThrowAnyException();
    }
}
