package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.service.SessionService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * With the Google sign-in gate on, a game master who is not a signed-in host (e.g. one who came back with a rejoin
 * link) manages only their own campaign on the admin page, and cannot import new ones.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "rrpg.auth.require-google-login=true")
class AdminGateTests {

    @LocalServerPort
    int port;
    @Autowired
    SessionService sessions;
    @Autowired
    GameSessionRepository campaigns;

    private final ObjectMapper json = new ObjectMapper();
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

    SessionInfo mine;
    SessionInfo other;

    @BeforeEach
    void setUp() throws Exception {
        // Created directly: over HTTP, creating a campaign needs a Google sign-in.
        mine = sessions.create(new CreateSessionRequest("Mine", "Morgan"));
        other = sessions.create(new CreateSessionRequest("Someone else's", "Robin"));
        HttpResponse<String> joined = send("POST", "/api/sessions/join",
                "{\"joinCode\":\"" + mine.joinCode() + "\",\"displayName\":\"Morgan\",\"rejoinKey\":\""
                        + mine.rejoinKey() + "\"}");
        assertThat(joined.statusCode()).as(joined.body()).isEqualTo(200);
        assertThat(json.readTree(joined.body()).get("role").asString()).isEqualTo("GM");
    }

    @Test
    void listsOnlyTheirOwnCampaign() throws Exception {
        HttpResponse<String> response = send("GET", "/api/admin/sessions", null);

        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode list = json.readTree(response.body());
        assertThat(list).hasSize(1);
        assertThat(list.get(0).get("id").asString()).isEqualTo(mine.sessionId().toString());
    }

    @Test
    void cannotManageOtherCampaigns() throws Exception {
        String base = "/api/admin/sessions/" + other.sessionId();
        assertThat(send("GET", base + "/game-master", null).statusCode()).isEqualTo(403);
        assertThat(send("GET", base + "/export", null).statusCode()).isEqualTo(403);
        assertThat(send("GET", base + "/images", null).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", base, null).statusCode()).isEqualTo(403);
        assertThat(campaigns.existsById(other.sessionId())).isTrue();
    }

    @Test
    void canStillManageTheirOwnCampaign() throws Exception {
        String base = "/api/admin/sessions/" + mine.sessionId();
        assertThat(send("GET", base + "/export", null).statusCode()).isEqualTo(200);
        assertThat(send("GET", base + "/images", null).statusCode()).isEqualTo(200);
    }

    @Test
    void cannotSeeOrChangeTheUsers_orGiveACampaignAway() throws Exception {
        assertThat(send("GET", "/api/admin/users", null).statusCode()).isEqualTo(403);
        assertThat(send("PATCH", "/api/admin/users/" + UUID.randomUUID(), "{\"status\":\"APPROVED\"}").statusCode())
                .isEqualTo(403);
        assertThat(send("PUT", "/api/admin/sessions/" + mine.sessionId() + "/owner", "{\"email\":\"a@b.c\"}")
                .statusCode()).isEqualTo(403);
    }

    @Test
    void cannotImportACampaign() throws Exception {
        String boundary = "b0undary";
        String body = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"c.rrpg.zip\"\r\n"
                + "Content-Type: application/zip\r\n\r\nnot a zip\r\n--" + boundary + "--\r\n";
        HttpResponse<String> response = http.send(
                HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/admin/sessions/import"))
                        .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                        .header("X-XSRF-TOKEN", xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(403);
    }

    private HttpResponse<String> send(String method, String path, String body) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("X-XSRF-TOKEN", xsrf())
                .method(method, body == null
                        ? HttpRequest.BodyPublishers.noBody()
                        : HttpRequest.BodyPublishers.ofString(body));
        if (body != null) {
            request.header("Content-Type", "application/json");
        }
        return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private String xsrf() throws Exception {
        http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/auth/status")).build(),
                HttpResponse.BodyHandlers.discarding());
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
    }
}
