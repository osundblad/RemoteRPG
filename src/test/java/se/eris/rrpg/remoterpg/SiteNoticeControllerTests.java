package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.service.SiteNotice;
import se.eris.rrpg.remoterpg.web.SiteNoticeController;
import se.eris.rrpg.remoterpg.web.SiteNoticeController.NoticeRequest;

import java.security.Principal;
import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.config.RrpgAuthProperties.ADMIN_ROLE;
import static se.eris.rrpg.remoterpg.config.RrpgAuthProperties.HOST_ROLE;
import static se.eris.rrpg.remoterpg.config.RrpgAuthProperties.SUPERADMIN_ROLE;

/** Who puts up the notice at the top of the home page, as production runs (with the sign-in gate): admins only. */
@SignInRequiredTest
class SiteNoticeControllerTests {

    @Autowired
    SiteNoticeController controller;
    @Autowired
    SiteNotice notice;

    @AfterEach
    void takeItDown() {
        notice.set(null);
    }

    /** As the request is authenticated for a Google sign-in: the user's roles only. */
    private static Principal signedIn(String... roles) {
        return UsernamePasswordAuthenticationToken.authenticated("someone@example.com", null,
                Arrays.stream(roles).map(role -> new SimpleGrantedAuthority("ROLE_" + role)).toList());
    }

    @Test
    void anAdminOrSuperadminPutsItUpAndTakesItDown() {
        assertThat(controller.set(new NoticeRequest(" Down tonight "), signedIn(HOST_ROLE, ADMIN_ROLE)))
                .containsEntry("text", "Down tonight");
        assertThat(notice.current()).isEqualTo("Down tonight");

        assertThat(controller.set(new NoticeRequest(""), signedIn(HOST_ROLE, ADMIN_ROLE, SUPERADMIN_ROLE)))
                .containsEntry("text", null);
        assertThat(notice.current()).isNull();
    }

    @Test
    void nobodyElse_notEvenAGameMaster() {
        assertThatThrownBy(() -> controller.set(new NoticeRequest("Mine"), signedIn(HOST_ROLE, "GM")))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(notice.current()).isNull();
    }
}
