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
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AccountDeletionPreview;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.service.AccountDeletion;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignMembers.CampaignEvent;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users.Actor;
import se.eris.rrpg.remoterpg.service.Users.ServerRole;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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
    JdbcIndexedSessionRepository httpSessions;

    private final List<CampaignEvent> published = new ArrayList<>();
    private final List<UUID> cutOff = new ArrayList<>();
    private final Consumer<CharacterSheets.Change> noSheets = _ -> {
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
        assertThat(preview.ownedCampaigns()).containsExactly("Owned " + tag);
        assertThat(preview.otherCampaigns()).containsExactly("Theirs " + tag);
        assertThat(preview.tableProjects()).containsExactly("Tables " + tag);

        deletion.delete(own(leaving), leaving.getId(), true, published::add, noSheets, cutOff::add);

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

        deletion.delete(own(leaving), leaving.getId(), true, published::add, noSheets, cutOff::add);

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

        assertThatThrownBy(() -> deletion.delete(own(leaving), leaving.getId(), true, failing, noSheets, cutOff::add))
                .hasMessage("not announced");

        assertThat(campaigns.findById(owned.sessionId())).isEmpty();
        assertThat(cutOff).containsExactlyInAnyOrder(owned.participantId(), guest.participantId(),
                played.participantId());
        assertThat(users.findById(leaving.getId())).as("the user, whom the last step deletes").isPresent();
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
            deletion.delete(own(admin), user.getId(), false, published::add, noSheets, cutOff::add);

            assertThat(users.findById(user.getId())).isEmpty();
        }

        @Test
        void aUserNobodyElses() {
            AppUser user = user("Plain", false);
            AppUser other = user("Victim", false);

            assertThatThrownBy(() -> deletion.delete(own(user), other.getId(), false, published::add, noSheets,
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
            deletion.delete(superadmin, otherAdmin.getId(), false, published::add, noSheets, cutOff::add);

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
}
