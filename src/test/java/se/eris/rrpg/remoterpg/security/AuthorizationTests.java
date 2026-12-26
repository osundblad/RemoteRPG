package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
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
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** Who may do what, decided in one place (see Authorization). */
class AuthorizationTests {

    private static final Authorization UNGATED = new Authorization(new RrpgAuthProperties(false, List.of()));
    private static final Authorization GATED = new Authorization(new RrpgAuthProperties(true, List.of()));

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
            refused(() -> access.requireAdminOf(approved, gm, UUID.randomUUID()),
                    HttpStatus.FORBIDDEN, "Only an admin may manage");
        }

        @Test
        void anyOtherGmAdministersOnlyTheirOwnCampaign_andCannotImport() {
            Principal rejoined = signedIn(gm, "GM");

            assertThat(access.serverAdmin(rejoined)).isFalse();
            assertThatCode(() -> access.requireAdminOf(rejoined, gm, ownCampaign)).doesNotThrowAnyException();
            refused(() -> access.requireAdminOf(rejoined, gm, UUID.randomUUID()),
                    HttpStatus.FORBIDDEN, "Only an admin may manage");
            refused(() -> access.requireHost(rejoined), HttpStatus.FORBIDDEN, "Only an approved signed-in user");
        }

        @Test
        void aPlayerAdministersNothing() {
            ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.PLAYER);

            refused(() -> access.requireAdminOf(signedIn(player, "PLAYER"), player, ownCampaign),
                    HttpStatus.FORBIDDEN, "Only an admin may manage");
        }
    }

    @Test
    void withoutTheSignInGateAGmAdministersTheirOwnCampaignOnly_asAnyoneMayBeAGm() {
        Authorization access = new Authorization(new RrpgAuthProperties(false, List.of()));
        Principal anyGm = signedIn(gm, "GM");

        assertThat(access.serverAdmin(anyGm)).isFalse();
        assertThat(access.superadmin(anyGm)).isFalse();
        assertThatCode(() -> access.requireAdminOf(anyGm, gm, gm.sessionId())).doesNotThrowAnyException();
        refused(() -> access.requireAdminOf(anyGm, gm, UUID.randomUUID()),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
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
            refused(() -> access.requireLibraryEditor(signedIn(player, "PLAYER")),
                    HttpStatus.FORBIDDEN, "Only an admin may change the image library");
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
            assertThatCode(() -> UNGATED.requireOwner(gm, ownCampaign, owner, owner, owner))
                    .doesNotThrowAnyException();
            refused(() -> UNGATED.requireOwner(gm, ownCampaign, owner, UUID.randomUUID(), owner),
                    HttpStatus.FORBIDDEN, "owner");
            refused(() -> UNGATED.requireOwner(gm, ownCampaign, owner, null, owner),
                    HttpStatus.FORBIDDEN, "Only the campaign's owner");
        }

        /**
         * The owner's campaign login alone does not do it: a browser that still holds it after somebody else signed in
         * there, or with nobody signed in, is refused. A superadmin's switch to the owner's place runs the campaign as
         * them (it counts only while a superadmin is signed in).
         */
        @Test
        void isSignedInAsThemselves_unlessASuperadminSwitchedToTheirPlace() {
            refused(() -> UNGATED.requireOwner(gm, ownCampaign, owner, owner, UUID.randomUUID()),
                    HttpStatus.FORBIDDEN, "Only the campaign's owner");
            refused(() -> UNGATED.requireOwner(gm, ownCampaign, owner, owner, null),
                    HttpStatus.FORBIDDEN, "Only the campaign's owner");
            ParticipantPrincipal visit = new ParticipantPrincipal(gm.participantId(), ownCampaign, Role.GM, false,
                    true);
            assertThatCode(() -> UNGATED.requireOwner(visit, ownCampaign, owner, owner, UUID.randomUUID()))
                    .doesNotThrowAnyException();
        }

        /**
         * Where people sign in, its owner left it: no GM, nor a superadmin in a GM's place, does what an owner does.
         */
        @Test
        void isNobodyInACampaignWithoutOneWhereThePeopleSignIn() {
            assertThat(GATED.gmsOwn(null)).isFalse();
            assertThat(UNGATED.gmsOwn(null)).isTrue();
            assertThat(UNGATED.gmsOwn(owner)).isFalse();
            refused(() -> GATED.requireOwner(gm, ownCampaign, null, owner, owner),
                    HttpStatus.FORBIDDEN, "no owner now");
            assertThatCode(() -> GATED.requireOwner(gm, ownCampaign, owner, owner, owner)).doesNotThrowAnyException();
        }

        @Test
        void isEveryGmWithoutTheGateInACampaignNobodyOwns_butNeverAPlayerOrAnotherCampaignsGm() {
            ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.PLAYER);

            assertThatCode(() -> UNGATED.requireOwner(gm, ownCampaign, null, null, null))
                    .doesNotThrowAnyException();
            refused(() -> UNGATED.requireOwner(player, ownCampaign, null, null, null),
                    HttpStatus.FORBIDDEN, "Only the game master");
            refused(() -> UNGATED.requireOwner(gm, UUID.randomUUID(), null, null, null),
                    HttpStatus.FORBIDDEN, "Not a participant");
        }
    }

    /** Switching to a campaign or downloading it from the admin page. */
    @Test
    void aCampaignIsOpenedByASuperadminOrItsOwner_andWithoutTheGateByItsGms() {
        Authorization access = new Authorization(new RrpgAuthProperties(true, List.of()));
        UUID owner = UUID.randomUUID();
        Principal someone = signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE);
        Principal superadmin = signedIn(gm, "GM", RrpgAuthProperties.ADMIN_ROLE, RrpgAuthProperties.SUPERADMIN_ROLE);

        assertThat(access.canOpen(superadmin, Optional.empty(), Optional.empty(), owner, ownCampaign)).isTrue();
        assertThat(access.canOpen(someone, Optional.of(gm), Optional.of(owner), owner, ownCampaign)).isTrue();
        assertThat(access.canOpen(someone, Optional.of(gm), Optional.of(UUID.randomUUID()), owner, ownCampaign))
                .as("its GM, but not its owner").isFalse();
        assertThat(access.canOpen(someone, Optional.of(gm), Optional.empty(), null, ownCampaign))
                .as("its GM, when nobody owns it").isFalse();
        assertThat(UNGATED.canOpen(someone, Optional.of(gm), Optional.empty(), null, ownCampaign)).isTrue();
        assertThat(UNGATED.canOpen(someone, Optional.of(gm), Optional.empty(), null, UUID.randomUUID())).isFalse();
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
        refused(() -> Authorization.requireUserAdmin(Users.ServerRole.USER), HttpStatus.FORBIDDEN, "Only an admin");
        refused(() -> Authorization.requireUserAdmin(null), HttpStatus.FORBIDDEN, "Only an admin");
        refused(() -> access.requireSuperadmin(signedIn(gm, RrpgAuthProperties.ADMIN_ROLE)),
                HttpStatus.FORBIDDEN, "Only a superadmin");
    }

    @Test
    void aCampaignsMembersAndGameMasters() {
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.PLAYER);

        assertThatCode(() -> Authorization.requireMember(player, ownCampaign)).doesNotThrowAnyException();
        refused(() -> Authorization.requireMember(player, UUID.randomUUID()),
                HttpStatus.FORBIDDEN, "Not a participant");
        refused(() -> Authorization.requireGm(player, ownCampaign), HttpStatus.FORBIDDEN, "Only the game master");
        assertThatCode(() -> Authorization.requireGm(gm, ownCampaign)).doesNotThrowAnyException();
        refused(() -> Authorization.requireGm(gm, UUID.randomUUID()), HttpStatus.FORBIDDEN, "Not a participant");
    }

    @Test
    void aGameMasterOfTheCampaign_isNeitherAPlayerNorAnotherCampaignsGm_norNobody() {
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), ownCampaign, Role.PLAYER);

        assertThat(Authorization.isGmOf(gm, ownCampaign)).isTrue();
        assertThat(Authorization.isGmOf(gm, UUID.randomUUID())).isFalse();
        assertThat(Authorization.isGmOf(player, ownCampaign)).isFalse();
        assertThat(Authorization.isGmOf(null, ownCampaign)).isFalse();
        assertThatCode(() -> Authorization.requireGm(gm, ownCampaign, "No")).doesNotThrowAnyException();
        refused(() -> Authorization.requireGm(player, ownCampaign, "Only the GM shares"),
                HttpStatus.FORBIDDEN, "Only the GM shares");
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
        }, Optional.empty(), UUID.randomUUID())).doesNotThrowAnyException();
        UUID owner = UUID.randomUUID();
        refused(() -> access.requireMayDelete(signedIn(gm, "GM"), gm::equals, Optional.of(owner), null),
                HttpStatus.FORBIDDEN, "Only the campaign's owner or an admin can delete it");
        assertThatCode(() -> UNGATED.requireMayDelete(signedIn(gm, "GM"), gm::equals, Optional.empty(), null))
                .as("a GM of one nobody owns, without the gate").doesNotThrowAnyException();
        Principal approved = signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE);
        assertThatCode(() -> access.requireMayDelete(approved, gm::equals, Optional.of(owner), owner))
                .doesNotThrowAnyException();
        refused(() -> access.requireMayDelete(signedIn(gm, "GM"), gm::equals, Optional.of(owner), owner),
                HttpStatus.FORBIDDEN, "waits for an admin's approval");
        // The login to the owner's place, on a browser signed in as somebody else or nobody
        for (Optional<UUID> user : List.of(Optional.of(UUID.randomUUID()), Optional.<UUID>empty())) {
            refused(() -> access.requireMayDelete(signedIn(gm, "GM"), gm::equals, user, owner),
                    HttpStatus.FORBIDDEN, "Only the campaign's owner or an admin can delete it");
        }
        refused(() -> access.requireMayDelete(signedIn(gm, "GM"), _ -> false, Optional.empty(), null),
                HttpStatus.FORBIDDEN, "Only the campaign's owner or an admin can delete it");
        // No campaign login.
        refused(() -> access.requireMayDelete(signedIn(null, "GM"), _ -> true, Optional.empty(), null),
                HttpStatus.FORBIDDEN, "Only the campaign's owner or an admin can delete it");
    }

    @Test
    void openingACampaignIsRefusedToWhoMayNotOpenIt() {
        Authorization access = new Authorization(new RrpgAuthProperties(true, List.of()));
        UUID owner = UUID.randomUUID();
        Principal someone = signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE);

        assertThatCode(() -> access.requireCanOpen(someone, Optional.of(gm), Optional.of(owner), owner, ownCampaign))
                .doesNotThrowAnyException();
        refused(() -> access.requireCanOpen(someone, Optional.of(gm), Optional.empty(), owner, ownCampaign),
                HttpStatus.FORBIDDEN, "Only the campaign's owner or a superadmin can switch to it");
    }

    /** One an admin has set back to pending does not switch until approved again; the download stays theirs. */
    @Test
    void anOwnerSwitchesToTheirCampaignWhileApprovedOnly_andDownloadsItAlways() {
        UUID owner = UUID.randomUUID();
        Principal pending = signedIn(gm, "GM");
        Principal approved = signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE);
        Optional<ParticipantPrincipal> login = Optional.of(gm);

        assertThat(GATED.canOpen(pending, login, Optional.of(owner), owner, ownCampaign)).isFalse();
        assertThat(GATED.canDownload(pending, login, Optional.of(owner), owner, ownCampaign)).isTrue();
        refused(() -> GATED.requireCanOpen(pending, login, Optional.of(owner), owner, ownCampaign),
                HttpStatus.FORBIDDEN, "waits for an admin's approval");
        refused(() -> GATED.requireCanDownload(pending, login, Optional.of(UUID.randomUUID()), owner, ownCampaign),
                HttpStatus.FORBIDDEN, "Only the campaign's owner or a superadmin can download it");
        refused(() -> GATED.requireCanOpen(pending, login, Optional.of(UUID.randomUUID()), owner, ownCampaign),
                HttpStatus.FORBIDDEN, "Only the campaign's owner or a superadmin can switch to it");
        assertThat(GATED.canOpen(approved, login, Optional.of(owner), owner, ownCampaign)).isTrue();
        assertThat(GATED.canDownload(approved, login, Optional.of(owner), owner, ownCampaign)).isTrue();
    }

    /** An admin looks at a campaign nobody owns before giving it away; to switch to it they take it over first. */
    @Test
    void anAdminDownloadsACampaignWithoutAnOwner_butNoOther_andItsGmsDoNot() {
        Principal admin = signedIn(null, RrpgAuthProperties.ADMIN_ROLE);
        Principal gms = signedIn(gm, "GM", RrpgAuthProperties.HOST_ROLE);
        Optional<UUID> user = Optional.of(UUID.randomUUID());

        assertThatCode(() -> GATED.requireCanDownload(admin, Optional.empty(), user, null, ownCampaign))
                .doesNotThrowAnyException();
        assertThat(GATED.canOpen(admin, Optional.empty(), user, null, ownCampaign)).isFalse();
        refused(() -> GATED.requireCanDownload(admin, Optional.empty(), user, UUID.randomUUID(), ownCampaign),
                HttpStatus.FORBIDDEN, "download it");
        refused(() -> GATED.requireCanDownload(gms, Optional.of(gm), user, null, ownCampaign),
                HttpStatus.FORBIDDEN, "download it");
        assertThat(UNGATED.canDownload(signedIn(gm, "GM"), Optional.of(gm), Optional.empty(), null, ownCampaign))
                .isTrue();
    }

    @Test
    void anAdminDeletesACampaignWithoutAnOwnerAsAnAdmin_andTheirOwnAsItsOwner() {
        Principal admin = signedIn(gm, RrpgAuthProperties.ADMIN_ROLE);
        UUID me = UUID.randomUUID();

        assertThat(GATED.deletesAsAdmin(admin, Optional.of(me), null)).isTrue();
        assertThat(GATED.deletesAsAdmin(admin, Optional.of(me), UUID.randomUUID())).isTrue();
        assertThat(GATED.deletesAsAdmin(admin, Optional.of(me), me)).isFalse();
        assertThat(GATED.deletesAsAdmin(signedIn(gm, "GM"), Optional.of(me), me)).isFalse();
    }
}
