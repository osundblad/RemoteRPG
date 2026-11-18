package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AdminUserDto;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.Account;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.InstanceOfAssertFactories.LIST;

/** Signing in with Google, Discord or Telegram, and when two of them are one person (see AccessControl.md). */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "rrpg.auth.superadmins=chief@example.com")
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

    private static Account discord(String email, boolean verified) {
        return new Account(SignInProvider.DISCORD, UUID.randomUUID().toString(), email, verified, "Discord name");
    }

    private static Account telegram(String name) {
        return new Account(SignInProvider.TELEGRAM, UUID.randomUUID().toString(), null, false, name);
    }

    private AppUser userOf(Account account) {
        return users.userOf(account).orElseThrow();
    }

    @Test
    void discordWithTheSameVerifiedEmailIsTheSameUser() {
        String email = unique("both");
        Account viaGoogle = google(email);
        users.signedIn(viaGoogle);

        Account viaDiscord = discord(email.toUpperCase(), true);
        users.signedIn(viaDiscord);

        assertThat(userOf(viaDiscord).getId()).isEqualTo(userOf(viaGoogle).getId());
        assertThat(identities.findByUserIdIn(List.of(userOf(viaGoogle).getId()))).hasSize(2);
    }

    @Test
    void anUnverifiedEmailNeverJoinsSomeoneElse() {
        String email = unique("victim");
        Account viaGoogle = google(email);
        users.signedIn(viaGoogle);

        Account impostor = discord(email, false);
        users.signedIn(impostor);

        assertThat(userOf(impostor).getId()).isNotEqualTo(userOf(viaGoogle).getId());
        assertThat(userOf(impostor).getEmail()).isNull();
    }

    @Test
    void telegramIsANewPendingUserWithNoEmail_unlessSomeoneIsSignedInOnTheBrowser() {
        Account alone = telegram("Ann Andersson");
        assertThat(users.signedIn(alone)).isEqualTo(ServerRole.PENDING);
        assertThat(userOf(alone).getEmail()).isNull();
        assertThat(userOf(alone).getName()).isEqualTo("Ann Andersson");

        Account viaGoogle = google(unique("linker"));
        users.signedIn(viaGoogle);
        Account added = telegram("Linker");
        users.signedIn(added, userOf(viaGoogle).getId());
        assertThat(userOf(added).getId()).isEqualTo(userOf(viaGoogle).getId());
    }

    @Test
    void aSuperadminIsOneWhicheverWayTheySignIn() {
        Account viaDiscord = discord("Chief@Example.com", true);
        assertThat(users.signedIn(viaDiscord)).isEqualTo(ServerRole.SUPERADMIN);

        Account viaTelegram = telegram("Chief");
        users.signedIn(viaTelegram, userOf(viaDiscord).getId());
        assertThat(users.roleOf(viaTelegram)).isEqualTo(ServerRole.SUPERADMIN);

        // An unverified claim to the address is nothing.
        assertThat(users.signedIn(discord("chief@example.com", false))).isEqualTo(ServerRole.PENDING);
    }

    @Test
    void aBlockedUserIsBlockedWhicheverWayTheySignIn() {
        String email = unique("blocked");
        Account viaGoogle = google(email);
        users.signedIn(viaGoogle);
        AppUser user = userOf(viaGoogle);
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);

        assertThat(users.signedIn(discord(email, true))).isEqualTo(ServerRole.BLOCKED);
    }

    @Test
    void theUsersPageShowsHowEachSignsIn() {
        Account viaGoogle = google(unique("shown"));
        users.signedIn(viaGoogle);
        users.signedIn(telegram("Shown"), userOf(viaGoogle).getId());
        Account tgOnly = telegram("Only Telegram");
        users.signedIn(tgOnly);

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

    @Test
    void someoneWithoutAnEmailIsNeverFoundByOne() {
        users.signedIn(telegram("No email"));

        assertThatThrownBy(() -> users.approvedUserWithEmail(" "))
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode())
                        .isEqualTo(HttpStatus.NOT_FOUND));
    }
}
