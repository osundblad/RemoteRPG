package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.web.AdminSessionController;

import java.security.Principal;
import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * An admin signed in with Google uses the Game sessions page without being in any campaign (see AccessControl.md);
 * without the admin role and a campaign login, it is closed.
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

    SessionInfo campaign;

    /** As the request is authenticated for a Google sign-in with no campaign login: the user's roles only. */
    private static Principal signedIn(String... roles) {
        return UsernamePasswordAuthenticationToken.authenticated("someone@example.com", null,
                Arrays.stream(roles).map(role -> new SimpleGrantedAuthority("ROLE_" + role)).toList());
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    @BeforeEach
    void setUp() {
        campaign = sessions.create(new CreateSessionRequest("Someone's", "GM"));
    }

    @Test
    void anAdminManagesEveryCampaignWithoutBeingInOne() throws Exception {
        Principal adminUser = signedIn("GM_ALLOWED", "ADMIN");

        assertThat(admin.list(adminUser)).extracting(AdminSessionDto::id).contains(campaign.sessionId());
        assertThat(admin.images(campaign.sessionId(), adminUser)).isEmpty();
        assertThat(admin.gameMaster(campaign.sessionId(), adminUser).participantId())
                .isEqualTo(campaign.participantId());
        MockHttpServletResponse exported = new MockHttpServletResponse();
        admin.export(campaign.sessionId(), adminUser, exported);
        assertThat(exported.getContentAsByteArray()).isNotEmpty();

        // An import names its GM after the admin's Google account when they are in no campaign.
        SessionInfo imported = admin.importArchive(
                new MockMultipartFile("file", "c.rrpg.zip", "application/zip", exported.getContentAsByteArray()),
                adminUser, new MockHttpServletRequest());
        assertThat(imported.role().name()).isEqualTo("GM");

        admin.delete(campaign.sessionId(), adminUser);
        assertThat(campaigns.existsById(campaign.sessionId())).isFalse();
    }

    @Test
    void withoutTheAdminRoleOrACampaignLoginItIsClosed() {
        Principal approved = signedIn("GM_ALLOWED");

        assertThatThrownBy(() -> admin.list(approved))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.UNAUTHORIZED));
        assertThatThrownBy(() -> admin.images(campaign.sessionId(), approved))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.delete(campaign.sessionId(), approved))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> admin.gameMaster(campaign.sessionId(), approved))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(campaigns.existsById(campaign.sessionId())).isTrue();
    }
}
