package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.service.Users;

import java.security.Principal;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Who may do what, decided in one place (see Authorization). */
class AuthorizationTests {

    private final UUID ownCampaign = UUID.randomUUID();
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.GM);

    private static Principal signedIn(ParticipantPrincipal participant, String... roles) {
        List<SimpleGrantedAuthority> authorities = Arrays.stream(roles)
                .map(role -> new SimpleGrantedAuthority("ROLE_" + role)).toList();
        return UsernamePasswordAuthenticationToken.authenticated(participant, null, authorities);
    }

    @Nested
    class WithTheSignInGate {

        private final Authorization access = new Authorization(new RrpgAuthProperties(true, List.of("host@example.com")));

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
        Authorization access = new Authorization(new RrpgAuthProperties(false, List.of()));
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
            Authorization access = new Authorization(new RrpgAuthProperties(true, List.of()));

            assertThat(access.libraryEditor(signedIn(gm, "GM", RrpgAuthProperties.ADMIN_ROLE))).isTrue();
            assertThat(access.libraryEditor(signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE))).isFalse();
            assertThatThrownBy(() -> access.requireLibraryEditor(signedIn(player, "PLAYER")))
                    .isInstanceOf(ResponseStatusException.class);
        }

        @Test
        void withoutTheGate_anyGmChangesIt_butNotAPlayer() {
            Authorization access = new Authorization(new RrpgAuthProperties(false, List.of()));

            assertThatCode(() -> access.requireLibraryEditor(signedIn(gm, "GM"))).doesNotThrowAnyException();
            assertThat(access.libraryEditor(signedIn(player, "PLAYER"))).isFalse();
        }
    }

    @Nested
    class ACampaignsOwner {

        private final UUID owner = UUID.randomUUID();

        @Test
        void isAGmWhoseUserOwnsIt() {
            assertThatCode(() -> Authorization.requireOwner(gm, ownCampaign, owner, owner)).doesNotThrowAnyException();
            assertThatThrownBy(() -> Authorization.requireOwner(gm, ownCampaign, owner, UUID.randomUUID()))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("owner");
            assertThatThrownBy(() -> Authorization.requireOwner(gm, ownCampaign, owner, null))
                    .isInstanceOf(ResponseStatusException.class);
        }

        @Test
        void isEveryGmInACampaignNobodyOwns_butNeverAPlayerOrAnotherCampaignsGm() {
            ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.PLAYER);

            assertThatCode(() -> Authorization.requireOwner(gm, ownCampaign, null, null)).doesNotThrowAnyException();
            assertThatThrownBy(() -> Authorization.requireOwner(player, ownCampaign, null, null))
                    .isInstanceOf(ResponseStatusException.class);
            assertThatThrownBy(() -> Authorization.requireOwner(gm, UUID.randomUUID(), null, null))
                    .isInstanceOf(ResponseStatusException.class);
        }
    }

    /** Switching to a campaign or downloading it from the admin page. */
    @Test
    void aCampaignIsOpenedByASuperadminOrItsOwner_oneNobodyOwnsByItsGms() {
        Authorization access = new Authorization(new RrpgAuthProperties(true, List.of()));
        UUID owner = UUID.randomUUID();
        Principal someone = signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE);
        Principal superadmin = signedIn(gm, "GM", RrpgAuthProperties.ADMIN_ROLE, RrpgAuthProperties.SUPERADMIN_ROLE);

        assertThat(access.canOpen(superadmin, Optional.empty(), Optional.empty(), owner, ownCampaign)).isTrue();
        assertThat(access.canOpen(someone, Optional.of(gm), Optional.of(owner), owner, ownCampaign)).isTrue();
        assertThat(access.canOpen(someone, Optional.of(gm), Optional.of(UUID.randomUUID()), owner, ownCampaign))
                .as("its GM, but not its owner").isFalse();
        assertThat(access.canOpen(someone, Optional.of(gm), Optional.empty(), null, ownCampaign)).isTrue();
        assertThat(access.canOpen(someone, Optional.of(gm), Optional.empty(), null, UUID.randomUUID())).isFalse();
    }

    @Test
    void theServersAdministratorsManageUsers_anyoneElseDoesNot() {
        Authorization access = new Authorization(new RrpgAuthProperties(true, List.of()));

        assertThat(access.administratorRole(signedIn(gm, RrpgAuthProperties.ADMIN_ROLE)))
                .isEqualTo(Users.ServerRole.ADMIN);
        assertThat(access.administratorRole(signedIn(gm, RrpgAuthProperties.ADMIN_ROLE,
                RrpgAuthProperties.SUPERADMIN_ROLE))).isEqualTo(Users.ServerRole.SUPERADMIN);
        assertThat(access.administratorRole(signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE))).isNull();
        assertThatCode(() -> Authorization.requireUserAdmin(Users.ServerRole.ADMIN)).doesNotThrowAnyException();
        assertThatThrownBy(() -> Authorization.requireUserAdmin(Users.ServerRole.USER))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> Authorization.requireUserAdmin(null)).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> access.requireSuperadmin(signedIn(gm, RrpgAuthProperties.ADMIN_ROLE)))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void aCampaignsMembersAndGameMasters() {
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.PLAYER);

        assertThatCode(() -> Authorization.requireMember(player, ownCampaign)).doesNotThrowAnyException();
        assertThatThrownBy(() -> Authorization.requireMember(player, UUID.randomUUID()))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> Authorization.requireGm(player, ownCampaign))
                .isInstanceOf(ResponseStatusException.class);
        assertThatCode(() -> Authorization.requireGm(gm, ownCampaign)).doesNotThrowAnyException();
        assertThatThrownBy(() -> Authorization.requireGm(gm, UUID.randomUUID()))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void aGameMasterOfTheCampaign_isNeitherAPlayerNorAnotherCampaignsGm_norNobody() {
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.PLAYER);

        assertThat(Authorization.isGmOf(gm, ownCampaign)).isTrue();
        assertThat(Authorization.isGmOf(gm, UUID.randomUUID())).isFalse();
        assertThat(Authorization.isGmOf(player, ownCampaign)).isFalse();
        assertThat(Authorization.isGmOf(null, ownCampaign)).isFalse();
        assertThatCode(() -> Authorization.requireGm(gm, ownCampaign, "No")).doesNotThrowAnyException();
        assertThatThrownBy(() -> Authorization.requireGm(player, ownCampaign, "Only the GM shares"))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Only the GM shares");
        assertThatThrownBy(() -> Authorization.requireGm(gm, UUID.randomUUID(), "Only the GM shares"))
                .as("refused with the same reason, not as a stranger").hasMessageContaining("Only the GM shares");
    }

    /** The campaigns listed on the admin page. */
    @Test
    void anAdminAdministersEveryCampaign_aGmTheirOwn_aPlayerNone() {
        Authorization access = new Authorization(new RrpgAuthProperties(true, List.of()));
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.PLAYER);
        Principal admin = signedIn(null, RrpgAuthProperties.ADMIN_ROLE);

        assertThat(access.administers(admin, null, UUID.randomUUID())).isTrue();
        assertThat(access.administers(signedIn(gm, "GM"), gm, ownCampaign)).isTrue();
        assertThat(access.administers(signedIn(gm, "GM"), gm, UUID.randomUUID())).isFalse();
        assertThat(access.administers(signedIn(player, "PLAYER"), player, ownCampaign)).isFalse();

        assertThat(access.managedBy(admin)).accepts(UUID.randomUUID(), ownCampaign);
        assertThat(access.managedBy(signedIn(gm, "GM"))).accepts(ownCampaign).rejects(UUID.randomUUID());
        assertThat(access.managedBy(signedIn(player, "PLAYER"))).rejects(ownCampaign);
    }

    @Test
    void aCampaignIsDeletedByAnAdmin_orByWhoOwnsOrRunsIt() {
        Authorization access = new Authorization(new RrpgAuthProperties(true, List.of()));

        assertThatCode(() -> access.requireMayDelete(signedIn(gm, RrpgAuthProperties.ADMIN_ROLE), _ -> {
            throw new AssertionError("not asked for an admin");
        })).doesNotThrowAnyException();
        assertThatCode(() -> access.requireMayDelete(signedIn(gm, "GM"), gm::equals)).doesNotThrowAnyException();
        assertThatThrownBy(() -> access.requireMayDelete(signedIn(gm, "GM"), _ -> false))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Only the campaign's owner or an admin can delete it");
        assertThatThrownBy(() -> access.requireMayDelete(signedIn(null, "GM"), _ -> true))
                .as("no campaign login").isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void openingACampaignIsRefusedToWhoMayNotOpenIt() {
        Authorization access = new Authorization(new RrpgAuthProperties(true, List.of()));
        UUID owner = UUID.randomUUID();
        Principal someone = signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE);

        assertThatCode(() -> access.requireCanOpen(someone, Optional.of(gm), Optional.of(owner), owner, ownCampaign))
                .doesNotThrowAnyException();
        assertThatThrownBy(() -> access.requireCanOpen(someone, Optional.of(gm), Optional.empty(), owner, ownCampaign))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Only the campaign's owner or a superadmin can switch to it or download it");
    }
}
