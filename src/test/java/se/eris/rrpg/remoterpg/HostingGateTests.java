package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * With the Google gate on, only a signed-in allowlisted host may create a game; everyone can still join, and the
 * SPA can read the gate state from {@code /api/auth/status}.
 */
@SignInRequiredTest
class HostingGateTests {

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private HttpTestClient browser;

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
    }

    private HttpResponse<String> post(String path, String body) throws Exception {
        return browser.post(path, body);
    }

    @Test
    void statusReportsThatHostingNeedsSignIn() throws Exception {
        HttpResponse<String> response = browser.get("/api/auth/status");
        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode status = json.readTree(response.body());
        assertThat(status.get("loginRequired").asBoolean()).isTrue();
        assertThat(status.get("canHost").asBoolean()).isFalse();
    }

    @Test
    void anonymousVisitorsCannotCreateAGame() throws Exception {
        HttpResponse<String> response = post("/api/sessions",
                "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        assertThat(response.statusCode()).isEqualTo(401);
    }

    @Test
    void joiningIsStillOpenToEveryone() throws Exception {
        // A made-up join code is "not found" rather than "unauthorized": the endpoint is reachable without login.
        HttpResponse<String> response = post("/api/sessions/join",
                "{\"joinCode\":\"NOPE1234\",\"displayName\":\"Alice\",\"rejoinKey\":null}");
        assertThat(response.statusCode()).isEqualTo(404);
    }
}
