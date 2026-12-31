package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AccountDeletionPreview;
import se.eris.rrpg.remoterpg.dto.SharedCampaigns;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.AccountDeletion;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignMembers.CampaignEvent;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.Actor;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.assertj.core.api.Assertions.tuple;

/**
 * Deleting an account (see AccessControl.md): what goes with it, and who may delete whose. A user who owns a campaign,
 * plays in another one and has a table project is deleted with all of it, and every browser signed in to them is
 * signed out.
 */
@ApplicationTest
class AccountDeletionTests {

    @Autowired
    AccountDeletion deletion;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    GeneratorProjectRepository projects;
    @Autowired
    FindByIndexNameSessionRepository<? extends Session> httpSessions;
    @Autowired
    Users service;
    @Autowired
    GeneratorService generator;
    @Autowired
    UserAccess access;
    @Autowired
    DataSource dataSource;

    private final List<CampaignEvent> published = new ArrayList<>();
    private final List<UUID> cutOff = new ArrayList<>();
    private final Consumer<CharacterSheets.Change> noSheets = _ -> {
    };

    private final Consumer<UUID> noUser = _ -> {
    };

    private String tag;

    @BeforeEach
    void tag() {
        tag = UUID.randomUUID().toString().substring(0, 8);
    }

    private AppUser user(String name, boolean admin) {
        AppUser user = new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag);
        user.setStatus(UserStatus.APPROVED);
        user.setAdmin(admin);
        return users.save(user);
    }

    private static Actor own(AppUser user) {
        return new Actor(user.isAdmin() ? ServerRole.ADMIN : ServerRole.USER, user.getId());
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    /** A browser's HTTP session signed in with the provider's account; its id. */
    private String signedInSession(SignInProvider provider, String subject) {
        OAuth2AuthenticationToken token = new OAuth2AuthenticationToken(
                new DefaultOAuth2User(List.of(), Map.of("id", subject), "id"), List.of(), provider.registrationId());
        return saved(httpSessions, token);
    }

    /** A new session of the repository holding the sign-in, saved: its id. */
    private static <S extends Session> String saved(SessionRepository<S> repository,
                                                    OAuth2AuthenticationToken signIn) {
        S session = repository.createSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(signIn));
        repository.save(session);
        return session.getId();
    }

    @Test
    void anAccountGoesWithTheCampaignsItOwns_itsPlacesInOthers_itsProjects_andEveryBrowsersSignIn() {
        AppUser leaving = user("Leaving", false);
        AppUser other = user("Other", false);
        String subject = "subject-" + tag;
        identities.save(new UserIdentity(leaving.getId(), SignInProvider.DISCORD, subject));
        String discordSession = signedInSession(SignInProvider.DISCORD, subject);
        // The same number at another provider is somebody else
        String telegramSession = signedInSession(SignInProvider.TELEGRAM, subject);

        SessionInfo owned = sessions.create(new CreateSessionRequest("Owned " + tag, null), leaving.getId());
        SessionInfo guest = members.join(new JoinSessionRequest(owned.joinCode(), "Guest", null), null).info();
        SessionInfo theirs = sessions.create(new CreateSessionRequest("Theirs " + tag, null), other.getId());
        SessionInfo played = members.join(new JoinSessionRequest(theirs.joinCode(), null, null), leaving.getId())
                .info();
        projects.save(new GeneratorProject(GeneratorOwner.ofUser(leaving.getId()), "Leaving", "Tables " + tag));

        AccountDeletionPreview preview = deletion.preview(own(leaving), leaving.getId(), true);
        assertThat(preview.displayName()).isEqualTo(leaving.getDisplayName());
        assertThat(preview.ownedCampaigns()).isEmpty();
        assertThat(preview.sharedCampaigns())
                .containsExactly(new AccountDeletionPreview.Shared("Owned " + tag, 1, List.of(), null));
        assertThat(preview.otherCampaigns()).containsExactly("Theirs " + tag);
        assertThat(preview.tableProjects()).containsExactly("Tables " + tag);

        deletion.delete(own(leaving), leaving.getId(), true, SharedCampaigns.DELETE, published::add, noSheets, noUser,
                cutOff::add);

        assertThat(users.findById(leaving.getId())).isEmpty();
        assertThat(identities.findByUserIdIn(List.of(leaving.getId()))).isEmpty();
        assertThat(campaigns.findById(owned.sessionId())).isEmpty();
        assertThat(campaigns.findById(theirs.sessionId())).isPresent();
        assertThat(participants.findBySessionIdOrderByCreatedAt(theirs.sessionId()))
                .extracting(participant -> participant.getId())
                .containsExactly(theirs.participantId());
        assertThat(projects.findByOwnerOrderByNameAsc(GeneratorOwner.ofUser(leaving.getId()))).isEmpty();
        // Everybody in the deleted campaign, and the user where they played, is cut off
        assertThat(cutOff).containsExactlyInAnyOrder(owned.participantId(), guest.participantId(),
                played.participantId());
        // The players of the campaign they left see them go
        assertThat(published).singleElement().satisfies(event -> {
            assertThat(event.sessionId()).isEqualTo(theirs.sessionId());
            assertThat(event.event().type()).isEqualTo(EventType.PARTICIPANT_REMOVED);
        });
        assertThat(httpSessions.findById(discordSession)).isNull();
        assertThat(httpSessions.findById(telegramSession)).isNotNull();
        assertThat(deletion.preview(own(other), other.getId(), true).otherCampaigns()).isEmpty();
    }

    @Test
    void aDeletionTriedAgainFinishesWhatIsLeft() {
        AppUser leaving = user("Again", false);
        SessionInfo owned = sessions.create(new CreateSessionRequest("Half " + tag, null), leaving.getId());
        // As if a deletion had deleted the campaign before it failed
        sessions.deleteCampaign(owned.sessionId());

        deletion.delete(own(leaving), leaving.getId(), true, SharedCampaigns.DELETE, published::add, noSheets, noUser,
                cutOff::add);

        assertThat(cutOff).isEmpty();
        assertThat(users.findById(leaving.getId())).isEmpty();
    }

    /** Whom a step took away is cut off as it is done, not at the end: a later step may fail, or take long. */
    @Test
    void aDeletionThatFailsHalfwayStillCutsOffWhomItTookAway() {
        AppUser leaving = user("Halfway", false);
        AppUser other = user("Other", false);
        SessionInfo owned = sessions.create(new CreateSessionRequest("Owned " + tag, null), leaving.getId());
        SessionInfo guest = members.join(new JoinSessionRequest(owned.joinCode(), "Guest", null), null).info();
        SessionInfo theirs = sessions.create(new CreateSessionRequest("Theirs " + tag, null), other.getId());
        SessionInfo played = members.join(new JoinSessionRequest(theirs.joinCode(), null, null), leaving.getId())
                .info();
        Consumer<CampaignEvent> failing = _ -> {
            throw new IllegalStateException("not announced");
        };

        assertThatThrownBy(() -> deletion.delete(own(leaving), leaving.getId(), true, SharedCampaigns.DELETE, failing,
                noSheets, noUser,
                cutOff::add))
                .hasMessage("not announced");

        assertThat(campaigns.findById(owned.sessionId())).isEmpty();
        assertThat(cutOff).containsExactlyInAnyOrder(owned.participantId(), guest.participantId(),
                played.participantId());
        assertThat(users.findById(leaving.getId())).as("the user, whom the last step deletes").isPresent();
    }

    /** While an account is deleted, nothing is made with it, and nothing that was made at that moment outlives it. */
    @Nested
    class Meanwhile {

        private AppUser leaving;
        private String subject;

        @BeforeEach
        void leaving() {
            leaving = user("Meanwhile", false);
            subject = "meanwhile-" + tag;
            identities.save(new UserIdentity(leaving.getId(), SignInProvider.DISCORD, subject));
        }

        private ServerRole signIn() {
            return service.signedIn(new Users.Account(SignInProvider.DISCORD, subject, null, false, "Leaving"), null);
        }

        private SessionInfo campaign(String name) {
            return sessions.create(new CreateSessionRequest(name + " " + tag, null), leaving.getId());
        }

        private void delete(Consumer<UUID> cutOffUser, Consumer<UUID> cutOffOne) {
            deletion.delete(own(leaving), leaving.getId(), true, SharedCampaigns.DELETE, published::add, noSheets,
                    cutOffUser, cutOffOne);
        }

        @Test
        void theUserIsBlockedAndCutOffBeforeAnythingGoes() {
            SessionInfo owned = campaign("Owned");
            List<ServerRole> signedInAs = new ArrayList<>();

            delete(id -> {
                assertThat(id).isEqualTo(leaving.getId());
                assertThat(campaigns.findById(owned.sessionId())).isPresent();
                assertThat(access.activeParticipant(login(owned), new UserAccess.KeptWith(id, 0))).isEmpty();
                signedInAs.add(signIn());
            }, _ -> signedInAs.add(signIn()));

            assertThat(signedInAs).containsExactly(ServerRole.BLOCKED, ServerRole.BLOCKED);
            assertThat(users.findById(leaving.getId())).isEmpty();
        }

        /** Made by a request let in before the user was blocked, once the campaigns to delete have been looked up. */
        @Test
        void aCampaignMadeOnceTheOthersAreBeingDeletedGoesToo() {
            campaign("Owned");
            List<SessionInfo> made = new ArrayList<>();

            delete(noUser, _ -> {
                if (made.isEmpty()) {
                    made.add(CompletableFuture.supplyAsync(() -> campaign("Late")).join());
                }
            });

            assertThat(users.findById(leaving.getId())).isEmpty();
            assertThat(made).singleElement().satisfies(late -> {
                assertThat(campaigns.findById(late.sessionId())).isEmpty();
                assertThat(access.activeParticipant(login(late),
                        new UserAccess.KeptWith(leaving.getId(), 0))).isEmpty();
            });
        }

        @Test
        void aDeletionThatNeverComesToAnEndIsRefused_andTheUserLetBackIn() {
            campaign("Owned");

            assertThatThrownBy(() -> delete(noUser,
                    _ -> CompletableFuture.runAsync(() -> campaign("Again")).join()))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.CONFLICT));

            assertThat(signIn()).isEqualTo(ServerRole.USER);
        }

        @Test
        void aDeletionThatFailsLetsTheUserSignInAgain_butNoLoginFromBefore() {
            SessionInfo owned = campaign("Owned");

            assertThatThrownBy(() -> delete(_ -> {
                throw new IllegalStateException("not closed");
            }, cutOff::add)).hasMessage("not closed");

            assertThat(signIn()).isEqualTo(ServerRole.USER);
            assertThat(access.activeParticipant(login(owned),
                    new UserAccess.KeptWith(leaving.getId(), 0))).isEmpty();
            assertThat(access.activeParticipant(login(owned),
                    new UserAccess.KeptWith(leaving.getId(), 1))).isPresent();
        }

        @Test
        void aUserAnAdminBlocksMeanwhileStaysBlockedWhenTheDeletionFails() {
            Actor admin = own(user("Admin", true));

            assertThatThrownBy(() -> delete(id -> {
                service.update(admin, id, new UpdateUserRequest(UserStatus.BLOCKED, null, null, null));
                throw new IllegalStateException("not closed");
            }, cutOff::add)).hasMessage("not closed");

            assertThat(signIn()).isEqualTo(ServerRole.BLOCKED);
        }

        /** An admin's block during a user's own deletion stands, so that they do not come back as a new user. */
        @Test
        void aUserAnAdminBlocksMeanwhileIsNotDeletedByTheirOwnDeletion() {
            Actor admin = own(user("Admin", true));

            assertThatThrownBy(() -> delete(
                    id -> service.update(admin, id, new UpdateUserRequest(UserStatus.BLOCKED, null, null, null)),
                    cutOff::add)).satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));

            assertThat(users.findById(leaving.getId())).isPresent();
            assertThat(signIn()).isEqualTo(ServerRole.BLOCKED);
        }

        @Test
        void aBlockedUserDoesNotDeleteTheirOwnAccount_butAnAdminDoes() {
            Actor admin = own(user("Admin", true));
            service.update(admin, leaving.getId(), new UpdateUserRequest(UserStatus.BLOCKED, null, null, null));

            assertThatThrownBy(() -> delete(noUser, cutOff::add))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
            assertThat(signIn()).isEqualTo(ServerRole.BLOCKED);

            deletion.delete(admin, leaving.getId(), false, SharedCampaigns.DELETE, published::add, noSheets, noUser,
                    cutOff::add);
            assertThat(users.findById(leaving.getId())).isEmpty();
        }

        @Test
        void aUserAnAdminWasDeletingStaysBlockedWhenThatFails() {
            Actor admin = own(user("Admin", true));

            assertThatThrownBy(() -> deletion.delete(admin, leaving.getId(), false, SharedCampaigns.DELETE,
                    published::add, noSheets, _ -> {
                throw new IllegalStateException("not closed");
            }, cutOff::add)).hasMessage("not closed");

            assertThat(signIn()).isEqualTo(ServerRole.BLOCKED);
        }

        /** Another's campaign stays theirs: it would be deleted with the account. An offer of it ends with the account. */
        @Test
        void noCampaignIsHandedToAUserWhoseAccountIsBeingDeleted() {
            AppUser other = user("Other", false);
            SessionInfo theirs = sessions.create(new CreateSessionRequest("Theirs " + tag, null), other.getId());
            SessionInfo coGm = members.join(new JoinSessionRequest(theirs.joinCode(), null, null), leaving.getId())
                    .info();
            ParticipantPrincipal owner =
                    new ParticipantPrincipal(theirs.participantId(), theirs.sessionId(), Role.GM);
            members.setRole(owner, other.getId(), theirs.sessionId(), coGm.participantId(), Role.GM);
            List<HttpStatus> refused = new ArrayList<>();

            delete(id -> {
                members.offerOwnership(owner, other.getId(), theirs.sessionId(), coGm.participantId());
                refused.add(status(catchThrowable(() -> sessions.setOwner(theirs.sessionId(), id))));
            }, cutOff::add);

            assertThat(refused).containsExactly(HttpStatus.CONFLICT);
            assertThat(users.findById(leaving.getId())).isEmpty();
            assertThat(campaigns.findById(theirs.sessionId())).isPresent().hasValueSatisfying(campaign -> {
                assertThat(campaign.getOwnerUserId()).isEqualTo(other.getId());
                assertThat(campaign.getOfferedToUserId()).isNull();
            });
            assertThat(published).filteredOn(e -> e.event().type() == EventType.OWNER_OFFER).singleElement()
                    .satisfies(e -> assertThat(e.event().privately())
                            .extracting(BoardEvent.Private::participantId, to -> to.event().offer())
                            .as("the owner is told that the offer ended")
                            .contains(tuple(theirs.participantId(), null)));
        }

        @Test
        void noTableProjectIsMadeForAUserWhoseAccountIsBeingDeletedOrGone() {
            ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
            String owner = GeneratorOwner.ofUser(leaving.getId());
            Runnable refused = () -> assertThatThrownBy(() -> generator.create(gm, owner,
                    new GeneratorProjectRequest("Late " + tag, "", false)))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.CONFLICT));

            delete(_ -> refused.run(), cutOff::add);

            refused.run();
            assertThat(projects.findByOwnerOrderByNameAsc(owner)).isEmpty();
        }

        /**
         * A campaign being saved as theirs at the very moment the user is deleted: the last step waits for it, finds it
         * and deletes nothing, so that it can be deleted first.
         */
        @Test
        void theUserStaysWhileACampaignBeingSavedIsTheirs() throws Exception {
            UUID other = campaign("Handed over").sessionId();
            Users.DeletionStarted started = service.startDeletion(own(leaving), leaving.getId(), true);
            try (Connection saving = dataSource.getConnection()) {
                saving.setAutoCommit(false);
                execute(saving, "update game_session set owner_user_id = null where id = ?", other);
                execute(saving, "update participant set user_id = null where session_id = ?", other);
                saving.commit();
                execute(saving, "update game_session set owner_user_id = ? where id = ?", leaving.getId(), other);
                CompletableFuture<Boolean> deleted =
                        CompletableFuture.supplyAsync(() -> service.delete(leaving.getId(), started));
                assertThatThrownBy(() -> deleted.get(500, TimeUnit.MILLISECONDS)).as("waits for the campaign")
                        .isInstanceOf(TimeoutException.class);
                saving.commit();

                assertThat(deleted.get(10, TimeUnit.SECONDS)).isFalse();
            }
            assertThat(users.findById(leaving.getId())).isPresent();
        }

        private static void execute(Connection connection, String sql, UUID... values) throws SQLException {
            try (PreparedStatement statement = connection.prepareStatement(sql)) {
                for (int i = 0; i < values.length; i++) {
                    statement.setObject(i + 1, values[i]);
                }
                statement.executeUpdate();
            }
        }
    }

    @Nested
    class WhoMayDelete {

        @Test
        void anyoneTheirOwn_butNotAnothersAsTheirOwn() {
            AppUser user = user("Self", false);
            AppUser other = user("NotSelf", false);

            assertThatThrownBy(() -> deletion.preview(own(user), other.getId(), true))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
            assertThat(deletion.preview(own(user), user.getId(), true).ownedCampaigns()).isEmpty();
        }

        @Test
        void nobodyNotSignedIn() {
            assertThatThrownBy(() -> deletion.preview(null, UUID.randomUUID(), true))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.UNAUTHORIZED));
        }

        @Test
        void anAdminAnotherUsers_butTheirOwnOnlyOnTheHomePage() {
            AppUser admin = user("Admin", true);
            AppUser user = user("Deleted", false);

            assertThatThrownBy(() -> deletion.preview(own(admin), admin.getId(), false))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
            deletion.delete(own(admin), user.getId(), false, SharedCampaigns.DELETE, published::add, noSheets, noUser,
                    cutOff::add);

            assertThat(users.findById(user.getId())).isEmpty();
        }

        @Test
        void aUserNobodyElses() {
            AppUser user = user("Plain", false);
            AppUser other = user("Victim", false);

            assertThatThrownBy(() -> deletion.delete(own(user), other.getId(), false, SharedCampaigns.DELETE,
                    published::add, noSheets, noUser,
                    cutOff::add))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
            assertThat(users.findById(other.getId())).isPresent();
        }

        @Test
        void anAdminsOnlyASuperadmin() {
            AppUser admin = user("Admin", true);
            AppUser otherAdmin = user("OtherAdmin", true);
            Actor superadmin = new Actor(ServerRole.SUPERADMIN, user("Super", false).getId());

            assertThatThrownBy(() -> deletion.preview(own(admin), otherAdmin.getId(), false))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
            deletion.delete(superadmin, otherAdmin.getId(), false, SharedCampaigns.DELETE, published::add, noSheets,
                    noUser, cutOff::add);

            assertThat(users.findById(otherAdmin.getId())).isEmpty();
        }

        @Test
        void neverASuperadmins_whoAreNamedInTheConfiguration() {
            // A superadmin of ApplicationTest's, as AdminUsersTests makes them
            AppUser made = new AppUser("root@example.com", "Root", "Root " + tag);
            made.setStatus(UserStatus.APPROVED);
            AppUser root = users.save(made);
            Actor asRoot = new Actor(ServerRole.SUPERADMIN, root.getId());
            Actor otherSuperadmin = new Actor(ServerRole.SUPERADMIN, user("Chief", false).getId());

            assertThatThrownBy(() -> deletion.preview(asRoot, root.getId(), true))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
            assertThatThrownBy(() -> deletion.preview(otherSuperadmin, root.getId(), false))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        }

        @Test
        void anAccountThatIsGoneIsNotFound() {
            Actor admin = own(user("Admin", true));

            assertThatThrownBy(() -> deletion.preview(admin, UUID.randomUUID(), false))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }
    }

    private static ParticipantPrincipal login(SessionInfo place) {
        return new ParticipantPrincipal(place.participantId(), place.sessionId(), place.role());
    }
}
