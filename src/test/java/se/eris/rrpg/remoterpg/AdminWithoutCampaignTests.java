package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.NewOwnerChoices;
import se.eris.rrpg.remoterpg.dto.SessionNameDto;
import se.eris.rrpg.remoterpg.dto.SetOwnerRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.service.CampaignDeletion;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.Memberships;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;
import se.eris.rrpg.remoterpg.web.AdminSessionController;
import se.eris.rrpg.remoterpg.web.SessionController;

import java.security.Principal;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The All campaigns page for people signed in with Google, in no campaign (see AccessControl.md): admins manage every
 * campaign, but only a campaign's owner or a superadmin switches to it and downloads it.
 */
@SignInRequiredTest
class AdminWithoutCampaignTests {

    @Autowired
    AdminSessionController admin;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    SessionLogin logins;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    SessionController sessionController;
    @Autowired
    PlayState state;
    @Autowired
    Memberships memberships;
    @Autowired
    CampaignDeletion deletion;

    AppUser owner;
    SessionInfo campaign;

    /** As the request is authenticated for a Google sign-in with no campaign login: the user's roles only. */
    private static Principal signedIn(String... roles) {
        return UsernamePasswordAuthenticationToken.authenticated("someone@example.com", null,
                Arrays.stream(roles).map(role -> new SimpleGrantedAuthority("ROLE_" + role)).toList());
    }

    /** A request from a browser signed in with Google as the user. */
    private static MockHttpServletRequest browserOf(AppUser user) {
        return browserOf(user, user.getEmail());
    }

    /** As {@link #browserOf(AppUser)}, with Google's word that the user has the email of the test's superadmin. */
    private static MockHttpServletRequest superadminsBrowser(AppUser user) {
        return browserOf(user, "superadmin@example.com");
    }

    private static MockHttpServletRequest browserOf(AppUser user, String email) {
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", user.getId().toString(), "email", email, "email_verified", true), "sub");
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(google, List.of(), "google")));
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(session);
        return request;
    }

    private AppUser approvedUser(String name) {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        AppUser user = new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag);
        user.setStatus(UserStatus.APPROVED);
        users.save(user);
        // Signs in with Google; its id there is the user's id, which browserOf uses.
        identities.save(new UserIdentity(user.getId(), SignInProvider.GOOGLE, user.getId().toString()));
        return user;
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    @BeforeEach
    void setUp() {
        owner = approvedUser("owner");
        campaign = sessions.create(new CreateSessionRequest("Someone's", "Owner GM"), owner.getId());
    }

    /**
     * Whether each campaign may be opened is told from its owner as the list reads it, from the database: no campaign
     * is read into memory for the list.
     */
    @Test
    void theListOfEveryCampaignReadsNoneIntoMemory() {
        SessionInfo unowned = sessions.create(new CreateSessionRequest("Nobody's", "Guest GM"), null);
        StoreProbe.forget(state, campaign.sessionId());
        StoreProbe.forget(state, unowned.sessionId());

        List<AdminSessionDto> listed = admin.list(signedIn("GM_ALLOWED", "ADMIN"), Optional.empty(), browserOf(owner));

        assertThat(listed).filteredOn(s -> s.id().equals(campaign.sessionId())).singleElement()
                .extracting(AdminSessionDto::canOpen).as("the owner's").isEqualTo(true);
        assertThat(listed).filteredOn(s -> s.id().equals(unowned.sessionId())).singleElement()
                .extracting(AdminSessionDto::canOpen).as("its GMs'").isEqualTo(false);
        assertThat(StoreProbe.loaded(state, campaign.sessionId())).isFalse();
        assertThat(StoreProbe.loaded(state, unowned.sessionId())).isFalse();
    }

    /**
     * A browser's logins, then the campaigns of the user signed in on it, as committed: none of their campaigns is
     * read into memory for the list, and a login whose participant was removed is left out.
     */
    @Test
    void theBrowsersLoginsAreListedWithoutReadingTheirCampaigns() {
        SessionInfo guests = sessions.create(new CreateSessionRequest("Guests'", "Guest GM"), null);
        SessionInfo joined = members.join(new JoinSessionRequest(guests.joinCode(), "Pippin", null), null).info();
        SessionInfo removed = members.join(new JoinSessionRequest(guests.joinCode(), "Merry", null), null).info();
        ParticipantPrincipal guestGm = new ParticipantPrincipal(guests.participantId(), guests.sessionId(), Role.GM);
        members.removeParticipant(guestGm, null, guests.sessionId(), removed.participantId());
        MockHttpServletRequest browser = browserOf(owner);
        logins.login(guestGm, browser);
        logins.login(new ParticipantPrincipal(joined.participantId(), joined.sessionId(), Role.PLAYER), browser);
        logins.login(new ParticipantPrincipal(removed.participantId(), removed.sessionId(), Role.PLAYER), browser);
        StoreProbe.forget(state, guests.sessionId());
        StoreProbe.forget(state, campaign.sessionId());

        List<SessionInfo> listed = sessionController.logins(browser);

        assertThat(listed).extracting(SessionInfo::participantId)
                .containsExactlyInAnyOrder(guests.participantId(), joined.participantId(), campaign.participantId());
        assertThat(listed.getLast().participantId()).as("the user's own campaign, after the browser's")
                .isEqualTo(campaign.participantId());
        assertThat(listed).filteredOn(info -> info.participantId().equals(joined.participantId())).singleElement()
                .satisfies(info -> {
                    assertThat(info.role()).isEqualTo(Role.PLAYER);
                    assertThat(info.displayName()).isEqualTo("Pippin");
                    assertThat(info.sessionName()).isEqualTo("Guests'");
                });
        assertThat(StoreProbe.loaded(state, guests.sessionId())).isFalse();
        assertThat(StoreProbe.loaded(state, campaign.sessionId())).isFalse();
    }

    /** Importing a campaign is for those who may host one: not a user signed in but not approved. */
    @Test
    void onlyAHostMayImportACampaign() {
        MockMultipartFile archive = new MockMultipartFile("file", "c.rrpg.zip", "application/zip", new byte[]{1});

        assertThatThrownBy(() -> admin.importArchive(archive, signedIn(), Optional.empty(), browserOf(owner)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void anAdminManagesEveryCampaign_butDoesNotSwitchToOrDownloadOthers() {
        Principal adminUser = signedIn("GM_ALLOWED", "ADMIN");
        MockHttpServletRequest browser = browserOf(approvedUser("admin"));

        assertThat(admin.list(adminUser, Principals.find(adminUser), browser))
                .filteredOn(s -> s.id().equals(campaign.sessionId()))
                .singleElement().extracting(AdminSessionDto::canOpen).isEqualTo(false);
        assertThat(admin.images(campaign.sessionId(), adminUser, Principals.find(adminUser))).isEmpty();
        assertThatThrownBy(() -> admin.enter(campaign.sessionId(), adminUser, Principals.find(adminUser), browser))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.export(campaign.sessionId(), adminUser, Principals.find(adminUser), browser,
                new MockHttpServletResponse()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));

        admin.delete(campaign.sessionId(), adminUser, browser);
        assertThat(campaigns.existsById(campaign.sessionId())).isFalse();
    }

    /** One deleted by an admin is marked so, which its owner cannot undo; by its owner, as an admin too, it is not. */
    @Test
    void anAdminsDeletionIsMarked_andTheTrashIsTheAdmins() {
        Principal adminUser = signedIn("GM_ALLOWED", "ADMIN");
        UUID id = campaign.sessionId();

        admin.delete(id, adminUser, browserOf(approvedUser("admin")));
        assertThat(admin.trash(adminUser)).filteredOn(row -> row.id().equals(id)).singleElement()
                .satisfies(row -> assertThat(row.byAdmin()).isTrue());
        admin.restore(id, adminUser);
        assertThat(campaigns.existsById(id)).isTrue();

        admin.delete(id, adminUser, browserOf(owner));
        assertThat(admin.trash(adminUser)).filteredOn(row -> row.id().equals(id)).singleElement()
                .satisfies(row -> assertThat(row.byAdmin()).isFalse());

        Principal approved = signedIn("GM_ALLOWED");
        assertThatThrownBy(() -> admin.trash(approved))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.restore(id, approved))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.deleteForGood(id, approved))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(campaigns.findAlsoInTrash(id)).isPresent();

        admin.deleteForGood(id, adminUser);
        assertThat(campaigns.findAlsoInTrash(id)).isEmpty();
    }

    /** The browser as {@link #browserOf} in the campaign its superadmin has switched to: their roles, and that login. */
    private Principal switched(MockHttpServletRequest browser, UUID campaignId) {
        Principal superadmin = signedIn("GM_ALLOWED", "ADMIN", "SUPERADMIN");
        admin.enter(campaignId, superadmin, Optional.empty(), browser);
        return UsernamePasswordAuthenticationToken.authenticated(logins.all(browser).getFirst(), null,
                ((UsernamePasswordAuthenticationToken) superadmin).getAuthorities());
    }

    /** Looking into a campaign first does not make a superadmin's deletion of it its owner's, or its GM's, own. */
    @Test
    void aSuperadminWhoSwitchedToACampaignDeletesItAsAnAdmin() {
        SessionInfo open = sessions.create(new CreateSessionRequest("Nobody's", "Guest GM"), null);
        for (UUID id : List.of(campaign.sessionId(), open.sessionId())) {
            MockHttpServletRequest browser = superadminsBrowser(approvedUser("root"));
            Principal superadmin = switched(browser, id);

            admin.delete(id, superadmin, browser);

            assertThat(admin.trash(superadmin)).filteredOn(row -> row.id().equals(id)).singleElement()
                    .satisfies(row -> assertThat(row.byAdmin()).isTrue());
        }
    }

    /**
     * The same browser, its user a superadmin no more, or somebody else signed in there: what the superadmin switched
     * to, an owner's place or a guest's, is in none of its lists and is not entered again.
     */
    @Test
    void whatASuperadminSwitchedToEndsWithBeingOne() {
        SessionInfo open = sessions.create(new CreateSessionRequest("Nobody's", "Guest GM"), null);
        AppUser root = approvedUser("root");
        MockHttpServletRequest browser = superadminsBrowser(root);
        switched(browser, campaign.sessionId());
        switched(browser, open.sessionId());
        assertThat(sessionController.logins(browser)).hasSize(2);

        for (AppUser now : List.of(root, approvedUser("next"))) {
            browser.getSession().setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                    browserOf(now).getSession().getAttribute(
                            HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY));

            assertThat(logins.all(browser)).isEmpty();
            assertThat(sessionController.logins(browser)).isEmpty();
            for (SessionInfo visited : List.of(campaign, open)) {
                assertThatThrownBy(() -> sessionController.enter(visited.participantId(), false, browser))
                        .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
            }
        }
    }

    /** The login to the owner's place deletes nothing on a browser signed in as somebody else, nor tells of it. */
    @Test
    void theOwnersLoginAloneDoesNotDeleteTheirCampaign() {
        UUID id = campaign.sessionId();
        // The owner and the other user are both approved
        Principal gm = UsernamePasswordAuthenticationToken.authenticated(
                new ParticipantPrincipal(campaign.participantId(), id, Role.GM), null,
                List.of(new SimpleGrantedAuthority("ROLE_GM_ALLOWED")));
        MockHttpServletRequest others = browserOf(approvedUser("other"));

        assertThatThrownBy(() -> admin.deletion(id, gm, others))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.delete(id, gm, others))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(campaigns.existsById(id)).isTrue();

        admin.delete(id, gm, browserOf(owner));
        assertThat(campaigns.existsById(id)).isFalse();
    }

    /** Its guest GM may not delete it, as nobody owns it: who is an admin too does so as an admin. */
    @Test
    void anAdminDeletesACampaignNobodyOwnsAsAnAdmin() {
        SessionInfo open = sessions.create(new CreateSessionRequest("Nobody's", "Guest GM"), null);
        Principal gm = UsernamePasswordAuthenticationToken.authenticated(
                new ParticipantPrincipal(open.participantId(), open.sessionId(), Role.GM), null,
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));

        admin.delete(open.sessionId(), gm, browserOf(approvedUser("admin")));

        assertThat(admin.trash(gm)).filteredOn(row -> row.id().equals(open.sessionId())).singleElement()
                .satisfies(row -> assertThat(row.byAdmin()).isTrue());
    }

    /**
     * A superadmin who switched to somebody's place, a user's or a guest's, neither archives the campaign on that
     * person's list, nor leaves it or deletes it for them; also when they enter it again from the home page.
     */
    @Test
    void aSuperadminOnAVisitDoesNothingThatIsThatPersonsOwn() {
        SessionInfo open = sessions.create(new CreateSessionRequest("Nobody's", "Guest GM"), null);
        SessionInfo second = members.join(new JoinSessionRequest(open.joinCode(), "Second", null), null).info();
        Participant secondGm = participants.findById(second.participantId()).orElseThrow();
        secondGm.setRole(Role.GM);
        participants.save(secondGm);
        for (SessionInfo visited : List.of(campaign, open)) {
            AppUser root = approvedUser("root");
            MockHttpServletRequest browser = superadminsBrowser(root);
            switched(browser, visited.sessionId());
            sessionController.enter(visited.participantId(), true, browser);
            Memberships.Member visitor = memberships.of(logins.all(browser), root.getId(), visited.participantId());

            assertThat(sessionController.logins(browser)).singleElement().satisfies(row -> {
                assertThat(row.mayArchive()).isFalse();
                assertThat(row.mayLeave()).isFalse();
                assertThat(row.mayDelete()).isFalse();
            });
            assertThatThrownBy(() -> members.archive(visitor, true))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
            assertThatThrownBy(() -> deletion.delete(visitor))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        }
        MockHttpServletRequest browser = superadminsBrowser(approvedUser("root"));
        switched(browser, open.sessionId());
        assertThatThrownBy(() -> members.leave(memberships.of(logins.all(browser), null, open.participantId()),
                _ -> {
                })).satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(participants.findById(open.participantId())).isPresent();
    }

    @Test
    void aSuperadminSwitchesToAndDownloadsAnyCampaign() throws Exception {
        Principal superadmin = signedIn("GM_ALLOWED", "ADMIN", "SUPERADMIN");
        MockHttpServletRequest browser = superadminsBrowser(approvedUser("root"));

        assertThat(admin.list(superadmin, Principals.find(superadmin), browser))
                .filteredOn(s -> s.id().equals(campaign.sessionId()))
                .singleElement().extracting(AdminSessionDto::canOpen).isEqualTo(true);
        String ownersName = sessions.me(new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(),
                Role.GM)).displayName();
        assertThat(admin.enter(campaign.sessionId(), superadmin, Principals.find(superadmin), browser).participantId())
                .isEqualTo(campaign.participantId());
        // The browser is in the campaign as its game master, and the owner keeps their name.
        assertThat(logins.all(browser)).first().satisfies(login -> {
            assertThat(login.participantId()).isEqualTo(campaign.participantId());
            assertThat(login.isGm()).isTrue();
        });
        assertThat(sessions.me(new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM))
                .displayName()).isEqualTo(ownersName);
        MockHttpServletResponse exported = new MockHttpServletResponse();
        admin.export(campaign.sessionId(), superadmin, Principals.find(superadmin), browser, exported);
        assertThat(exported.getContentAsByteArray()).isNotEmpty();

        // An import names its GM by the superadmin's display name, as they are in no campaign.
        SessionInfo imported = admin.importArchive(
                new MockMultipartFile("file", "c.rrpg.zip", "application/zip", exported.getContentAsByteArray()),
                superadmin, Principals.find(superadmin), browser);
        assertThat(imported.role().name()).isEqualTo("GM");
    }

    /**
     * An import names its GM by the user's display name, which has passed the name checks, never by what the sign-in
     * provider calls them: here an admin's name with a Cyrillic A.
     */
    @Test
    void anImportNamesItsGmByTheUsersDisplayName_notTheProviders() throws Exception {
        Principal approved = signedIn("GM_ALLOWED");
        MockHttpServletResponse exported = new MockHttpServletResponse();
        admin.export(campaign.sessionId(), approved, Principals.find(approved), browserOf(owner), exported);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        AppUser importer = new AppUser("importer-" + tag + "@example.com", "\u0410dministrator", "Kim " + tag);
        importer.setStatus(UserStatus.APPROVED);
        users.save(importer);
        identities.save(new UserIdentity(importer.getId(), SignInProvider.GOOGLE, importer.getId().toString()));

        SessionInfo imported = admin.importArchive(
                new MockMultipartFile("file", "c.rrpg.zip", "application/zip", exported.getContentAsByteArray()),
                approved, Principals.find(approved), browserOf(importer));

        assertThat(sessions.me(new ParticipantPrincipal(imported.participantId(), imported.sessionId(), Role.GM))
                .displayName()).isEqualTo("Kim " + tag);
    }

    @Test
    void theOwnerSwitchesToAndDownloadsTheirOwn_anotherUserDoesNot() throws Exception {
        Principal approved = signedIn("GM_ALLOWED");

        SessionInfo gm = admin.enter(campaign.sessionId(), approved, Principals.find(approved), browserOf(owner));
        assertThat(gm.participantId()).isEqualTo(campaign.participantId());
        MockHttpServletResponse exported = new MockHttpServletResponse();
        admin.export(campaign.sessionId(), approved, Principals.find(approved), browserOf(owner), exported);
        assertThat(exported.getContentAsByteArray()).isNotEmpty();

        MockHttpServletRequest someoneElse = browserOf(approvedUser("other"));
        assertThatThrownBy(() -> admin.enter(campaign.sessionId(), approved, Principals.find(approved), someoneElse))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.export(campaign.sessionId(), approved, Principals.find(approved), someoneElse,
                new MockHttpServletResponse()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void withoutTheAdminRoleOrACampaignLoginTheListIsClosed() {
        Principal approved = signedIn("GM_ALLOWED");

        assertThatThrownBy(() -> admin.list(approved, Principals.find(approved), new MockHttpServletRequest()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.UNAUTHORIZED));
        assertThatThrownBy(() -> admin.images(campaign.sessionId(), approved, Principals.find(approved)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.delete(campaign.sessionId(), approved,
                new MockHttpServletRequest()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(campaigns.existsById(campaign.sessionId())).isTrue();
    }

    /** Who the participant the browser is logged in to is: their user, and their role. */
    private Participant loggedInAs(MockHttpServletRequest browser) {
        return participants.findById(logins.all(browser).getFirst().participantId()).orElseThrow();
    }

    /**
     * An admin gives the campaign to somebody not in it: they join it as a game master, and switching to it logs them
     * in as themselves, never as the previous owner.
     */
    @Test
    void aCampaignGivenToSomebodyNotInItMakesThemAGameMasterOfTheirOwn() {
        AppUser next = approvedUser("next");
        admin.setOwner(campaign.sessionId(), new SetOwnerRequest(next.getId()), signedIn("GM_ALLOWED", "ADMIN"));

        Participant joined = participants.findBySessionIdAndUserId(campaign.sessionId(), next.getId()).orElseThrow();
        assertThat(joined.getRole()).isEqualTo(Role.GM);
        assertThat(joined.getDisplayName()).isEqualTo(next.getDisplayName());
        // The previous owner stays a game master
        assertThat(participants.findById(campaign.participantId()).orElseThrow().getRole()).isEqualTo(Role.GM);

        MockHttpServletRequest browser = browserOf(next);
        SessionInfo entered = admin.enter(campaign.sessionId(), signedIn("GM_ALLOWED"), Optional.empty(), browser);

        assertThat(entered.participantId()).isEqualTo(joined.getId()).isNotEqualTo(campaign.participantId());
        assertThat(loggedInAs(browser).getUserId()).isEqualTo(next.getId());
    }

    @Test
    void aCampaignGivenToOneOfItsPlayersMakesThemAGameMaster() {
        AppUser player = approvedUser("player");
        ParticipantPrincipal gm = new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM);
        members.addMember(gm, owner.getId(), campaign.sessionId(), player.getEmail());

        admin.setOwner(campaign.sessionId(), new SetOwnerRequest(player.getId()), signedIn("GM_ALLOWED", "ADMIN"));

        Participant member = participants.findBySessionIdAndUserId(campaign.sessionId(), player.getId()).orElseThrow();
        assertThat(member.getRole()).isEqualTo(Role.GM);
        assertThat(participants.findBySessionIdOrderByCreatedAt(campaign.sessionId())).hasSize(2);
    }

    /** Those in it come first, its GMs before its players; its owner, and whoever waits to be approved, are left out. */
    @Test
    void whoACampaignCanBeGivenToSaysWhatTheyAreInIt() {
        AppUser stranger = approvedUser("a-stranger");
        AppUser player = approvedUser("b-player");
        AppUser coGm = approvedUser("c-gm");
        AppUser waiting = approvedUser("waiting");
        waiting.setStatus(UserStatus.PENDING);
        users.save(waiting);
        ParticipantPrincipal gm = new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM);
        members.addMember(gm, owner.getId(), campaign.sessionId(), player.getEmail());
        members.addMember(gm, owner.getId(), campaign.sessionId(), coGm.getEmail());
        members.setRole(gm, owner.getId(), campaign.sessionId(), participants
                .findBySessionIdAndUserId(campaign.sessionId(), coGm.getId()).orElseThrow().getId(), Role.GM);

        NewOwnerChoices choices = admin.newOwners(campaign.sessionId(), signedIn("GM_ALLOWED", "ADMIN"),
                new MockHttpServletRequest());

        assertThat(choices.owner()).isEqualTo(owner.getDisplayName());
        assertThat(choices.ownerStays()).isTrue();
        assertThat(choices.users()).extracting(NewOwnerChoices.Choice::id)
                .startsWith(coGm.getId(), player.getId()).contains(stranger.getId())
                .doesNotContain(owner.getId(), waiting.getId());
        assertThat(choices.users()).extracting(NewOwnerChoices.Choice::place)
                .startsWith(Role.GM, Role.PLAYER, null);
        assertThat(choices.users().getFirst()).satisfies(first -> {
            assertThat(first.email()).isEqualTo(coGm.getEmail());
            assertThat(first.methods()).containsExactly("GOOGLE");
        });
    }

    @Test
    void aCampaignNobodyOwnsHasNoOwnerToStay() {
        SessionInfo unowned = sessions.create(new CreateSessionRequest("Nobody's", "Guest GM"), null);

        NewOwnerChoices choices = admin.newOwners(unowned.sessionId(), signedIn("GM_ALLOWED", "ADMIN"),
                new MockHttpServletRequest());

        assertThat(choices.owner()).isNull();
        assertThat(choices.ownerStays()).isFalse();
        assertThat(choices.users()).extracting(NewOwnerChoices.Choice::id).contains(owner.getId());
    }

    @Test
    void aCampaignIsNotGivenToSomebodyNotApproved() {
        AppUser waiting = approvedUser("waiting");
        waiting.setStatus(UserStatus.PENDING);
        users.save(waiting);

        assertThatThrownBy(() -> admin.setOwner(campaign.sessionId(), new SetOwnerRequest(waiting.getId()),
                signedIn("GM_ALLOWED", "ADMIN")))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));

        assertThat(campaigns.findById(campaign.sessionId()).orElseThrow().getOwnerUserId()).isEqualTo(owner.getId());
    }

    @Test
    void anAdminRenamesACampaignTheyAreNotIn_andNobodyElseDoes() {
        SessionNameDto renamed = admin.rename(campaign.sessionId(), new SessionNameDto("  Dark Woods "),
                signedIn("GM_ALLOWED", "ADMIN"));

        assertThat(renamed.name()).isEqualTo("Dark Woods");
        assertThatThrownBy(() -> admin.rename(campaign.sessionId(), new SessionNameDto("Mine now"),
                signedIn("GM_ALLOWED")))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.rename(campaign.sessionId(), new SessionNameDto(" "),
                signedIn("GM_ALLOWED", "ADMIN")))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThat(campaigns.findById(campaign.sessionId()).orElseThrow().getName()).isEqualTo("Dark Woods");
    }

    /** A superadmin on a visit in a GM's place has the admins' page for it, so the home page does not offer it. */
    @Test
    void onlyAGameMasterRenamesFromTheHomePage_notOnAVisit() {
        Participant gm = participants.findById(campaign.participantId()).orElseThrow();
        AppUser player = approvedUser("player");
        members.addMember(new ParticipantPrincipal(gm.getId(), campaign.sessionId(), Role.GM),
                owner.getId(), campaign.sessionId(), player.getEmail());

        assertThat(members.campaignsOf(owner.getId())).singleElement().extracting(SessionInfo::mayRename)
                .isEqualTo(true);
        assertThat(members.campaignsOf(player.getId())).singleElement().extracting(SessionInfo::mayRename)
                .isEqualTo(false);
        Memberships.Member visit = new Memberships.Member(gm.getId(), campaign.sessionId(), Role.GM, null, "Owner GM",
                false, true, null);
        assertThatThrownBy(() -> sessions.rename(visit, "Visited", _ -> {
        })).satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
    }

    /** They were a GM as the request came, and a player once it had the campaign's turn. */
    @Test
    void aGameMasterMadeAPlayerMeanwhileDoesNotRename() {
        AppUser player = approvedUser("player");
        members.addMember(new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM),
                owner.getId(), campaign.sessionId(), player.getEmail());
        Participant now = participants.findBySessionIdAndUserId(campaign.sessionId(), player.getId()).orElseThrow();
        Memberships.Member asItWas = new Memberships.Member(now.getId(), campaign.sessionId(), Role.GM,
                player.getId(), now.getDisplayName());

        assertThatThrownBy(() -> sessions.rename(asItWas, "Too late", _ -> {
        })).satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(campaigns.findById(campaign.sessionId()).orElseThrow().getName()).isEqualTo("Someone's");
    }

    /** An owner given the campaign before owners were always its game masters switches in as a new GM of their own. */
    @Test
    void anOwnerNotInTheirCampaignSwitchesInAsThemselves() {
        AppUser given = approvedUser("given");
        GameSession stored = campaigns.findById(campaign.sessionId()).orElseThrow();
        stored.setOwnerUserId(given.getId()); // as setOwner did before
        campaigns.save(stored);

        MockHttpServletRequest browser = browserOf(given);
        SessionInfo entered = admin.enter(campaign.sessionId(), signedIn("GM_ALLOWED"), Optional.empty(), browser);

        assertThat(entered.participantId()).isNotEqualTo(campaign.participantId());
        assertThat(loggedInAs(browser).getUserId()).isEqualTo(given.getId());
        assertThat(loggedInAs(browser).getRole()).isEqualTo(Role.GM);
    }

    /**
     * A campaign from before user accounts is the first superadmin's, run by a guest game master: the superadmin
     * switches in as that game master, as before.
     */
    @Test
    void aSuperadminStillSwitchesInAsTheGameMasterOfACampaignTheyAreNotIn() {
        SessionInfo old = sessions.create(new CreateSessionRequest("From before accounts", "Guest GM"), null);
        AppUser root = approvedUser("root");
        GameSession stored = campaigns.findById(old.sessionId()).orElseThrow();
        stored.setOwnerUserId(root.getId());
        campaigns.save(stored);

        SessionInfo entered = admin.enter(old.sessionId(), signedIn("GM_ALLOWED", "ADMIN", "SUPERADMIN"),
                Optional.empty(), superadminsBrowser(root));

        assertThat(entered.participantId()).isEqualTo(old.participantId());
        assertThat(participants.findBySessionIdOrderByCreatedAt(old.sessionId())).hasSize(1);
    }
}
