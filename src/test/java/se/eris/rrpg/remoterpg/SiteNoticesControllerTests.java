package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.service.SiteNotices;
import se.eris.rrpg.remoterpg.service.SiteNotices.Level;
import se.eris.rrpg.remoterpg.service.SiteNotices.Notice;
import se.eris.rrpg.remoterpg.web.SiteNoticesController;
import se.eris.rrpg.remoterpg.web.SiteNoticesController.NoticeRequest;
import tools.jackson.databind.JsonNode;

import java.net.http.HttpResponse;
import java.security.Principal;
import java.util.Arrays;
import java.util.List;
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
class SiteNoticesControllerTests {

    @Autowired
    SiteNoticesController controller;
    @Autowired
    SiteNotices notices;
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

    private static NoticeRequest request(Level level, String text) {
        return new NoticeRequest(level, text, null);
    }

    @Test
    void anAdminOrSuperadminPutsUpChangesTakesDownAndPutsBack() {
        for (Principal admin : List.of(signedIn(HOST_ROLE, ADMIN_ROLE),
                signedIn(HOST_ROLE, ADMIN_ROLE, SUPERADMIN_ROLE))) {
            Notice notice = controller.putUp(request(Level.INFO, "Down tonight"), admin);
            Notice changed = controller.change(notice.id(), request(Level.WARNING, "Down at 20:00"), admin);
            assertThat(controller.up(admin)).containsExactly(changed);

            controller.takeDown(notice.id(), admin);
            assertThat(controller.up(admin)).isEmpty();
            controller.putBack(notice.id(), admin);
            assertThat(controller.up(admin)).containsExactly(changed);
            controller.takeDown(notice.id(), admin);
        }
    }

    @Test
    void nobodyElse_notEvenAGameMaster() {
        Notice notice = notices.putUp(Level.INFO, "Theirs", null);
        Principal gm = signedIn(HOST_ROLE, "GM");
        UUID id = notice.id();

        for (Runnable call : List.<Runnable>of(() -> controller.up(gm),
                () -> controller.putUp(request(Level.INFO, "Mine"), gm),
                () -> controller.change(id, request(Level.INFO, "Mine"), gm),
                () -> controller.takeDown(id, gm), () -> controller.putBack(id, gm))) {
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
