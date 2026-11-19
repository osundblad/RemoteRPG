package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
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
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.web.AdminSessionController;

import java.security.Principal;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The Game sessions page for people signed in with Google, in no campaign (see AccessControl.md): admins manage every
 * campaign, but only a campaign's owner or a superadmin switches to it and downloads it.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "rrpg.auth.require-google-login=true")
class AdminWithoutCampaignTests {

    @Autowired
    AdminSessionController admin;
    @Autowired
    SessionService sessions;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    SessionLogin logins;

    AppUser owner;
    SessionInfo campaign;

    /** As the request is authenticated for a Google sign-in with no campaign login: the user's roles only. */
    private static Principal signedIn(String... roles) {
        return UsernamePasswordAuthenticationToken.authenticated("someone@example.com", null,
                Arrays.stream(roles).map(role -> new SimpleGrantedAuthority("ROLE_" + role)).toList());
    }

    /** A request from a browser signed in with Google as the user. */
    private static MockHttpServletRequest browserOf(AppUser user) {
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", user.getId().toString(), "email", user.getEmail(), "email_verified", true), "sub");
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

    @Test
    void anAdminManagesEveryCampaign_butDoesNotSwitchToOrDownloadOthers() {
        Principal adminUser = signedIn("GM_ALLOWED", "ADMIN");
        MockHttpServletRequest browser = browserOf(approvedUser("admin"));

        assertThat(admin.list(adminUser, browser)).filteredOn(s -> s.id().equals(campaign.sessionId()))
                .singleElement().extracting(AdminSessionDto::canOpen).isEqualTo(false);
        assertThat(admin.images(campaign.sessionId(), adminUser)).isEmpty();
        assertThatThrownBy(() -> admin.enter(campaign.sessionId(), adminUser, browser))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.export(campaign.sessionId(), adminUser, browser,
                new MockHttpServletResponse()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));

        admin.delete(campaign.sessionId(), adminUser);
        assertThat(campaigns.existsById(campaign.sessionId())).isFalse();
    }

    @Test
    void aSuperadminSwitchesToAndDownloadsAnyCampaign() throws Exception {
        Principal superadmin = signedIn("GM_ALLOWED", "ADMIN", "SUPERADMIN");
        MockHttpServletRequest browser = browserOf(approvedUser("root"));

        assertThat(admin.list(superadmin, browser)).filteredOn(s -> s.id().equals(campaign.sessionId()))
                .singleElement().extracting(AdminSessionDto::canOpen).isEqualTo(true);
        String ownersName = sessions.me(new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(),
                Role.GM)).displayName();
        assertThat(admin.enter(campaign.sessionId(), superadmin, browser).participantId())
                .isEqualTo(campaign.participantId());
        // The browser is in the campaign as its game master, and the owner keeps their name.
        assertThat(logins.selected(browser)).hasValueSatisfying(login -> {
            assertThat(login.participantId()).isEqualTo(campaign.participantId());
            assertThat(login.isGm()).isTrue();
        });
        assertThat(sessions.me(new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM))
                .displayName()).isEqualTo(ownersName);
        MockHttpServletResponse exported = new MockHttpServletResponse();
        admin.export(campaign.sessionId(), superadmin, browser, exported);
        assertThat(exported.getContentAsByteArray()).isNotEmpty();

        // An import names its GM after the superadmin's Google account, as they are in no campaign.
        SessionInfo imported = admin.importArchive(
                new MockMultipartFile("file", "c.rrpg.zip", "application/zip", exported.getContentAsByteArray()),
                superadmin, browser);
        assertThat(imported.role().name()).isEqualTo("GM");
    }

    @Test
    void theOwnerSwitchesToAndDownloadsTheirOwn_anotherUserDoesNot() throws Exception {
        Principal approved = signedIn("GM_ALLOWED");

        SessionInfo gm = admin.enter(campaign.sessionId(), approved, browserOf(owner));
        assertThat(gm.participantId()).isEqualTo(campaign.participantId());
        MockHttpServletResponse exported = new MockHttpServletResponse();
        admin.export(campaign.sessionId(), approved, browserOf(owner), exported);
        assertThat(exported.getContentAsByteArray()).isNotEmpty();

        MockHttpServletRequest someoneElse = browserOf(approvedUser("other"));
        assertThatThrownBy(() -> admin.enter(campaign.sessionId(), approved, someoneElse))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.export(campaign.sessionId(), approved, someoneElse,
                new MockHttpServletResponse()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void withoutTheAdminRoleOrACampaignLoginTheListIsClosed() {
        Principal approved = signedIn("GM_ALLOWED");

        assertThatThrownBy(() -> admin.list(approved, new MockHttpServletRequest()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.UNAUTHORIZED));
        assertThatThrownBy(() -> admin.images(campaign.sessionId(), approved))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.delete(campaign.sessionId(), approved))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(campaigns.existsById(campaign.sessionId())).isTrue();
    }
}
