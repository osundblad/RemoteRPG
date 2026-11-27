package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Table projects belong to the user, by their id: the same whichever email they have now, or none. */
class GeneratorOwnerTests {

    private final UserAccess users = mock(UserAccess.class);
    private final GeneratorOwner owners = new GeneratorOwner(new RrpgAuthProperties(true, List.of()), users);

    private final MockHttpServletRequest request = new MockHttpServletRequest();

    private void signedIn(AppUser user, ServerRole role) {
        Users.Account account = Users.Account.google("123", user == null ? null : user.getEmail(), true, "Ann");
        when(users.currentSignIn(request)).thenReturn(Optional.of(new UserAccess.SignedIn(account, user, role)));
    }

    @Test
    void anApprovedUserOwnsByTheirId_withAnEmailOrWithout() {
        AppUser withEmail = new AppUser("ann@example.com", "Ann", "Ann");
        signedIn(withEmail, ServerRole.USER);
        assertThat(owners.of(request)).isEqualTo("user:" + withEmail.getId());

        AppUser telegramOnly = new AppUser(null, "Tim", "Tim");
        signedIn(telegramOnly, ServerRole.ADMIN);
        assertThat(owners.of(request)).isEqualTo("user:" + telegramOnly.getId());
    }

    @Test
    void nobodyOwnsWhileWaitingForApproval_orSignedOut_orWithoutAUser() {
        signedIn(new AppUser("p@example.com", "P", "P"), ServerRole.PENDING);
        assertThat(owners.of(request)).isNull();
        signedIn(null, ServerRole.SUPERADMIN);
        assertThat(owners.of(request)).isNull();
        assertThat(owners.of(new MockHttpServletRequest())).isNull();
    }

    @Test
    void withoutTheSignInGateEverybodyIsTheLocalOwner() {
        GeneratorOwner local = new GeneratorOwner(new RrpgAuthProperties(false, List.of()), users);
        assertThat(local.of(request)).isEqualTo(GeneratorOwner.LOCAL);
    }
}
