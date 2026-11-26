package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.TestcontainersConfiguration;
import tools.jackson.databind.ObjectMapper;

import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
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
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }

    private String xsrf() throws Exception {
        http.send(HttpRequest.newBuilder(uri("/api/auth/status")).build(), HttpResponse.BodyHandlers.discarding());
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
    }

    @Test
    void aCampaignsRequestSaysWhyItWasRefused() throws Exception {
        HttpResponse<String> created = http.send(HttpRequest.newBuilder(uri("/api/sessions"))
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(
                                "{\"sessionName\":\"Lost Mine\",\"displayName\":\"Morgan\"}"))
                        .build(),
                HttpResponse.BodyHandlers.ofString());
        String sessionId = json.readTree(created.body()).get("sessionId").asString();

        HttpResponse<String> refused = http.send(
                HttpRequest.newBuilder(uri("/api/sessions/" + sessionId + "/floor-textures/" + UUID.randomUUID()))
                        .header("X-XSRF-TOKEN", xsrf())
                        .DELETE()
                        .build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(refused.statusCode()).isEqualTo(404);
        assertThat(refused.body()).isEqualTo("{\"status\":404,\"message\":\"Texture not found\"}");
    }

    @Test
    void aRequestWithoutALoginIsRefusedAsBefore() throws Exception {
        HttpResponse<Void> response = http.send(
                HttpRequest.newBuilder(uri("/api/admin/sessions/00000000-0000-0000-0000-000000000000/export")).build(),
                HttpResponse.BodyHandlers.discarding());
        assertThat(response.statusCode()).isEqualTo(401);
    }
}
