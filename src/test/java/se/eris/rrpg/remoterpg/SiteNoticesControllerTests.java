package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.service.SiteNotices;
import se.eris.rrpg.remoterpg.service.SiteNotices.Level;
import se.eris.rrpg.remoterpg.service.SiteNotices.Notice;
import se.eris.rrpg.remoterpg.web.SiteNoticesController;
import se.eris.rrpg.remoterpg.web.SiteNoticesController.NoticeRequest;
import tools.jackson.databind.JsonNode;

import java.net.http.HttpResponse;
import java.security.Principal;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.config.RrpgAuthProperties.ADMIN_ROLE;
import static se.eris.rrpg.remoterpg.config.RrpgAuthProperties.HOST_ROLE;
import static se.eris.rrpg.remoterpg.config.RrpgAuthProperties.SUPERADMIN_ROLE;

/**
 * Who puts up the notices at the top of the home page, as production runs (with the sign-in gate): admins only; and
 * that everybody reads them.
 */
@SignInRequiredTest
@ExtendWith(OutputCaptureExtension.class)
class SiteNoticesControllerTests {

    @Autowired
    SiteNoticesController controller;
    @Autowired
    SiteNotices notices;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;
    @LocalServerPort
    int port;

    @AfterEach
    void takeThemDown() {
        notices.up().forEach(notice -> notices.takeDown(notice.id()));
    }

    /** As the request is authenticated for a Google sign-in: the user's roles only. */
    private static Principal signedIn(String... roles) {
        return UsernamePasswordAuthenticationToken.authenticated("someone@example.com", null,
                Arrays.stream(roles).map(role -> new SimpleGrantedAuthority("ROLE_" + role)).toList());
    }

    /** A request from a browser where nobody is signed in. */
    private static MockHttpServletRequest browser() {
        return new MockHttpServletRequest();
    }

    /** A request from a browser signed in with Google as the user. */
    private static MockHttpServletRequest browserOf(AppUser user) {
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", user.getId().toString(), "email", user.getEmail(), "email_verified", true), "sub");
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(google, List.of(), "google")));
        MockHttpServletRequest request = browser();
        request.setSession(session);
        return request;
    }

    private static NoticeRequest request(Level level, String text) {
        return new NoticeRequest(level, text, null);
    }

    @Test
    void anAdminOrSuperadminPutsUpChangesTakesDownAndPutsBack() {
        for (Principal admin : List.of(signedIn(HOST_ROLE, ADMIN_ROLE),
                signedIn(HOST_ROLE, ADMIN_ROLE, SUPERADMIN_ROLE))) {
            Notice notice = controller.putUp(request(Level.INFO, "Down tonight"), admin, browser());
            Notice changed = controller.change(notice.id(), request(Level.WARNING, "Down at 20:00"), admin, browser());
            assertThat(controller.up(admin)).containsExactly(changed);

            controller.takeDown(notice.id(), admin, browser());
            assertThat(controller.up(admin)).isEmpty();
            controller.putBack(notice.id(), admin, browser());
            assertThat(controller.up(admin)).containsExactly(changed);
            controller.takeDown(notice.id(), admin, browser());
        }
    }

    /** The log says who did what, by id: no email, nor what the notice says. Nothing done leaves no line. */
    @Test
    void eachChangeIsALineInTheLog_withTheAdminsId(CapturedOutput output) {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        AppUser admin = new AppUser("admin-" + tag + "@example.com", "Admin", "Admin " + tag);
        admin.setStatus(UserStatus.APPROVED);
        users.save(admin);
        identities.save(new UserIdentity(admin.getId(), SignInProvider.GOOGLE, admin.getId().toString()));
        Principal role = signedIn(HOST_ROLE, ADMIN_ROLE);
        String by = " by user " + admin.getId();

        UUID id = controller.putUp(request(Level.INFO, "Words " + tag), role, browserOf(admin)).id();
        Instant until = Instant.now().plus(Duration.ofHours(1)).truncatedTo(ChronoUnit.SECONDS);
        controller.change(id, new NoticeRequest(Level.CRITICAL, "Other words " + tag, until), role, browserOf(admin));
        controller.takeDown(id, role, browserOf(admin));
        controller.takeDown(id, role, browserOf(admin));
        controller.putBack(id, role, browserOf(admin));
        controller.putBack(id, role, browserOf(admin));

        assertThat(output.getAll().lines().filter(line -> line.contains(id.toString()))
                .map(line -> line.substring(line.indexOf("Notice "))))
                .containsExactly("Notice " + id + " (INFO) put up" + by, "Notice " + id + " (CRITICAL, until " + until + ") changed" + by,
                        "Notice " + id + " taken down" + by, "Notice " + id + " put back" + by);
        assertThat(output.getAll()).doesNotContain("ords " + tag).doesNotContain(admin.getEmail());
    }

    @Test
    void nobodyElse_notEvenAGameMaster() {
        Notice notice = notices.putUp(Level.INFO, "Theirs", null);
        Principal gm = signedIn(HOST_ROLE, "GM");
        UUID id = notice.id();

        for (Runnable call : List.<Runnable>of(() -> controller.up(gm),
                () -> controller.putUp(request(Level.INFO, "Mine"), gm, browser()),
                () -> controller.change(id, request(Level.INFO, "Mine"), gm, browser()),
                () -> controller.takeDown(id, gm, browser()), () -> controller.putBack(id, gm, browser()))) {
            assertThatThrownBy(call::run).isInstanceOfSatisfying(ResponseStatusException.class,
                    e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        }
        assertThat(notices.up()).containsExactly(notice);
    }

    @Test
    void everybodyReadsThem_withoutASignInOrASessionMadeForIt() throws Exception {
        Notice notice = notices.putUp(Level.CRITICAL, "Signing in is **down**", null);

        HttpResponse<String> read = new HttpTestClient(port).get("/api/notices");

        assertThat(read.statusCode()).isEqualTo(200);
        assertThat(read.headers().allValues("Set-Cookie")).noneMatch(cookie -> cookie.startsWith("SESSION"));
        JsonNode shown = HttpTestClient.json(read);
        assertThat(shown.size()).isEqualTo(1);
        assertThat(shown.get(0).propertyNames()).containsExactlyInAnyOrder("id", "level", "text");
        assertThat(shown.get(0).get("id").asString()).isEqualTo(notice.id().toString());
        assertThat(shown.get(0).get("level").asString()).isEqualTo("CRITICAL");
        assertThat(shown.get(0).get("text").asString()).isEqualTo("Signing in is **down**");
    }

    @Test
    void theAdminsListIsNotForEverybody() throws Exception {
        assertThat(new HttpTestClient(port).get("/api/admin/notices").statusCode()).isEqualTo(401);
    }
}
