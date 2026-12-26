package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.service.SessionService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * With the Google sign-in gate on, a game master who is not a signed-in host (e.g. one who came back with a rejoin
 * link) manages only their own campaign on the admin page, and cannot import new ones.
 */
@SignInRequiredTest
class AdminGateTests {

    @LocalServerPort
    int port;
    @Autowired
    SessionService sessions;
    @Autowired
    GameSessionRepository campaigns;

    private final ObjectMapper json = new ObjectMapper();
    private HttpTestClient browser;

    SessionInfo mine;
    SessionInfo other;

    @BeforeEach
    void setUp() throws Exception {
        browser = new HttpTestClient(port);
        // Created directly: over HTTP, creating a campaign needs a Google sign-in.
        mine = sessions.create(new CreateSessionRequest("Mine", "Morgan"), null);
        other = sessions.create(new CreateSessionRequest("Someone else's", "Robin"), null);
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
        assertThat(send("POST", base + "/enter", null).statusCode()).isEqualTo(403);
        assertThat(send("GET", base + "/export", null).statusCode()).isEqualTo(403);
        assertThat(send("GET", base + "/images", null).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", base, null).statusCode()).isEqualTo(403);
        assertThat(campaigns.existsById(other.sessionId())).isTrue();
    }

    /** A campaign there is none of is refused as an existing one is, so nobody can tell which ids are campaigns. */
    @Test
    void anUnknownCampaignIsRefusedAsAnotherOneIs() throws Exception {
        for (String base : new String[]{"/api/admin/sessions/" + other.sessionId(),
                "/api/admin/sessions/" + UUID.randomUUID()}) {
            assertThat(send("POST", base + "/enter", null).statusCode()).as(base).isEqualTo(403);
            assertThat(send("GET", base + "/export", null).statusCode()).as(base).isEqualTo(403);
            assertThat(send("GET", base + "/deletion", null).statusCode()).as(base).isEqualTo(403);
            assertThat(send("DELETE", base, null).statusCode()).as(base).isEqualTo(403);
        }
    }

    /** Nobody owns it, as it was made without a sign-in: its pictures are its GM's, the whole of it an owner's. */
    @Test
    void canStillManageThePicturesOfTheirOwnCampaign_butNotDownloadIt() throws Exception {
        String base = "/api/admin/sessions/" + mine.sessionId();
        assertThat(send("GET", base + "/export", null).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", base, null).statusCode()).isEqualTo(403);
        assertThat(send("GET", base + "/images", null).statusCode()).isEqualTo(200);
    }

    @Test
    void cannotSeeOrChangeTheUsers_orGiveACampaignAway() throws Exception {
        assertThat(send("GET", "/api/admin/users", null).statusCode()).isEqualTo(403);
        assertThat(send("PATCH", "/api/admin/users/" + UUID.randomUUID(), "{\"status\":\"APPROVED\"}").statusCode())
                .isEqualTo(403);
        assertThat(send("PUT", "/api/admin/sessions/" + mine.sessionId() + "/owner",
                "{\"userId\":\"" + UUID.randomUUID() + "\"}").statusCode()).isEqualTo(403);
        // Who it could be given to are the server's users, with their emails
        assertThat(send("GET", "/api/admin/sessions/" + mine.sessionId() + "/new-owners", null).statusCode())
                .isEqualTo(403);
    }

    /** They rename it on the board, the Campaign page or their home page; this is the admins' way to any campaign. */
    @Test
    void cannotRenameACampaignAsAnAdminDoes() throws Exception {
        for (SessionInfo campaign : new SessionInfo[]{mine, other}) {
            assertThat(send("PUT", "/api/admin/sessions/" + campaign.sessionId() + "/name", "{\"name\":\"Taken over\"}")
                    .statusCode()).isEqualTo(403);
            assertThat(campaigns.findById(campaign.sessionId()).orElseThrow().getName()).isNotEqualTo("Taken over");
        }
    }

    @Test
    void cannotImportACampaign() throws Exception {
        String boundary = "b0undary";
        String body = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"c.rrpg.zip\"\r\n"
                + "Content-Type: application/zip\r\n\r\nnot a zip\r\n--" + boundary + "--\r\n";
        HttpResponse<String> response = browser.send(browser.request("/api/admin/sessions/import")
                        .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                        .header("X-XSRF-TOKEN", browser.xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(403);
    }

    private HttpResponse<String> send(String method, String path, String body) throws Exception {
        return browser.send(method, path, body);
    }
}
