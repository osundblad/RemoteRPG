package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.HttpTestClient;
import se.eris.rrpg.remoterpg.TestcontainersConfiguration;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpResponse;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** A request refused on purpose, by any of the API's controllers, tells the browser why, so the page can show it. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class RefusalHttpTests {

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private HttpTestClient browser;

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
    }

    @Test
    void aCampaignsRequestSaysWhyItWasRefused() throws Exception {
        HttpResponse<String> created = browser.post("/api/sessions",
                "{\"sessionName\":\"Lost Mine\",\"displayName\":\"Morgan\"}");
        String sessionId = json.readTree(created.body()).get("sessionId").asString();

        HttpResponse<String> refused = browser.send("DELETE",
                "/api/sessions/" + sessionId + "/floor-textures/" + UUID.randomUUID(), null);

        assertThat(refused.statusCode()).isEqualTo(404);
        assertThat(refused.body()).isEqualTo("{\"status\":404,\"message\":\"Texture not found\"}");
    }

    @Test
    void aRequestWithoutALoginIsRefusedAsBefore() throws Exception {
        HttpResponse<Void> response = browser.send(
                browser.request("/api/admin/sessions/00000000-0000-0000-0000-000000000000/export").build(),
                HttpResponse.BodyHandlers.discarding());
        assertThat(response.statusCode()).isEqualTo(401);
    }
}
