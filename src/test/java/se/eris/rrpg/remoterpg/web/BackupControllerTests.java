package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.domain.BackupState;
import se.eris.rrpg.remoterpg.service.Backups;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

/** Only superadmins see and manage the backups; admins do not. */
class BackupControllerTests {

    private final Backups backups = mock(Backups.class);
    private final BackupController controller =
            new BackupController(backups, new Authorization(new RrpgAuthProperties(true, List.of())));

    private static TestingAuthenticationToken signedIn(String... roles) {
        return new TestingAuthenticationToken("someone", null, roles);
    }

    @Test
    void aSuperadminManagesTheBackups() {
        TestingAuthenticationToken superadmin = signedIn("ROLE_ADMIN", "ROLE_" + RrpgAuthProperties.SUPERADMIN_ROLE);

        controller.status(superadmin);
        controller.setDestination(new BackupController.DestinationRequest(BackupState.Destination.LOCAL), superadmin);
        controller.backUpNow(superadmin);

        verify(backups).status();
        verify(backups).setDestination(BackupState.Destination.LOCAL);
        verify(backups).requestNow();
    }

    @Test
    void anAdminOrAnybodyElseIsRefused() {
        for (TestingAuthenticationToken who : List.of(signedIn("ROLE_ADMIN"), signedIn("ROLE_GM"), signedIn())) {
            assertThatThrownBy(() -> controller.status(who)).isInstanceOf(ResponseStatusException.class)
                    .hasMessageContaining("superadmin");
            assertThatThrownBy(() -> controller.backUpNow(who)).isInstanceOf(ResponseStatusException.class);
            assertThatThrownBy(() -> controller.setDestination(
                    new BackupController.DestinationRequest(BackupState.Destination.LOCAL), who))
                    .isInstanceOf(ResponseStatusException.class);
        }
    }

    @Test
    void withoutTheSignInGateNobodyIsASuperadmin() {
        BackupController open = new BackupController(backups,
                new Authorization(new RrpgAuthProperties(false, List.of())));

        assertThatThrownBy(() -> open.status(signedIn("ROLE_ADMIN", "ROLE_" + RrpgAuthProperties.SUPERADMIN_ROLE)))
                .isInstanceOf(ResponseStatusException.class);
    }
}
