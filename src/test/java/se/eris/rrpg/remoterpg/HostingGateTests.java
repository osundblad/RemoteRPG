package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * With the Google gate on, only a signed-in allowlisted host may create a game; everyone can still join, and the
 * SPA can read the gate state from {@code /api/auth/status}.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "rrpg.auth.require-google-login=true")
class HostingGateTests {

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

    private String xsrf() throws Exception {
        http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/auth/status")).build(),
                HttpResponse.BodyHandlers.discarding());
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
    }

    private HttpResponse<String> post(String path, String body) throws Exception {
        return http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void statusReportsThatHostingNeedsSignIn() throws Exception {
        HttpResponse<String> response = http.send(
                HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/auth/status")).build(),
                HttpResponse.BodyHandlers.ofString());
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
