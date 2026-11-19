package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.security.Principal;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AdminAccessTests {

    private final UUID ownCampaign = UUID.randomUUID();
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.GM);

    private static Principal signedIn(ParticipantPrincipal participant, String... roles) {
        List<SimpleGrantedAuthority> authorities = Arrays.stream(roles)
                .map(role -> new SimpleGrantedAuthority("ROLE_" + role)).toList();
        return UsernamePasswordAuthenticationToken.authenticated(participant, null, authorities);
    }

    @Nested
    class WithTheSignInGate {

        private final AdminAccess access = new AdminAccess(new RrpgAuthProperties(true, List.of("host@example.com")));

        @Test
        void anAdminAdministersEveryCampaign() {
            Principal admin = signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE, RrpgAuthProperties.ADMIN_ROLE);

            assertThat(access.serverAdmin(admin)).isTrue();
            assertThatCode(() -> access.requireAdminOf(admin, gm, UUID.randomUUID())).doesNotThrowAnyException();
            assertThatCode(() -> access.requireHost(admin)).doesNotThrowAnyException();
        }

        @Test
        void anApprovedUserMayImportACampaign_butAdministersOnlyTheirOwn() {
            Principal approved = signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE);

            assertThat(access.serverAdmin(approved)).isFalse();
            assertThatCode(() -> access.requireHost(approved)).doesNotThrowAnyException();
            assertThatCode(() -> access.requireAdminOf(approved, gm, ownCampaign)).doesNotThrowAnyException();
            assertThatThrownBy(() -> access.requireAdminOf(approved, gm, UUID.randomUUID()))
                    .isInstanceOf(ResponseStatusException.class);
        }

        @Test
        void anyOtherGmAdministersOnlyTheirOwnCampaign_andCannotImport() {
            Principal rejoined = signedIn(gm, "GM");

            assertThat(access.serverAdmin(rejoined)).isFalse();
            assertThatCode(() -> access.requireAdminOf(rejoined, gm, ownCampaign)).doesNotThrowAnyException();
            assertThatThrownBy(() -> access.requireAdminOf(rejoined, gm, UUID.randomUUID()))
                    .isInstanceOf(ResponseStatusException.class);
            assertThatThrownBy(() -> access.requireHost(rejoined)).isInstanceOf(ResponseStatusException.class);
        }

        @Test
        void aPlayerAdministersNothing() {
            ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.PLAYER);

            assertThatThrownBy(() -> access.requireAdminOf(signedIn(player, "PLAYER"), player, ownCampaign))
                    .isInstanceOf(ResponseStatusException.class);
        }
    }

    @Test
    void withoutTheSignInGateAGmAdministersTheirOwnCampaignOnly_asAnyoneMayBeAGm() {
        AdminAccess access = new AdminAccess(new RrpgAuthProperties(false, List.of()));
        Principal anyGm = signedIn(gm, "GM");

        assertThat(access.serverAdmin(anyGm)).isFalse();
        assertThat(access.superadmin(anyGm)).isFalse();
        assertThatCode(() -> access.requireAdminOf(anyGm, gm, gm.sessionId())).doesNotThrowAnyException();
        assertThatThrownBy(() -> access.requireAdminOf(anyGm, gm, UUID.randomUUID()))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Nested
    class TheImageLibrary {

        private final ParticipantPrincipal player =
                new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.PLAYER);

        @Test
        void withTheGate_onlyAServerAdminChangesIt() {
            AdminAccess access = new AdminAccess(new RrpgAuthProperties(true, List.of()));

            assertThat(access.libraryEditor(signedIn(gm, "GM", RrpgAuthProperties.ADMIN_ROLE))).isTrue();
            assertThat(access.libraryEditor(signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE))).isFalse();
            assertThatThrownBy(() -> access.requireLibraryEditor(signedIn(player, "PLAYER")))
                    .isInstanceOf(ResponseStatusException.class);
        }

        @Test
        void withoutTheGate_anyGmChangesIt_butNotAPlayer() {
            AdminAccess access = new AdminAccess(new RrpgAuthProperties(false, List.of()));

            assertThatCode(() -> access.requireLibraryEditor(signedIn(gm, "GM"))).doesNotThrowAnyException();
            assertThat(access.libraryEditor(signedIn(player, "PLAYER"))).isFalse();
        }
    }
}
