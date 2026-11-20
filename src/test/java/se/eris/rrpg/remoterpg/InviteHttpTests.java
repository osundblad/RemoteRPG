package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import tools.jackson.databind.ObjectMapper;

import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Locale;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The page an invite link opens names the campaign before joining: open to anybody with the code, and counted like
 * joining when the code is wrong, so it cannot be used to guess codes. Its own context, as the throttle is per address.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"rrpg.join.max-failures=3", "rrpg.join.window=1h"})
class InviteHttpTests {

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();
    /** Someone else, who has not been to the site before: no session, no cookies. */
    private final HttpClient stranger = HttpClient.newHttpClient();

    @Test
    void namesTheCampaignOfARightCodeToAnybodyAndCountsOnlyWrongOnes() throws Exception {
        String code = createCampaign("Dragons of the North");

        // Any number of lookups with a right code, in any case and to somebody without a session, count for nothing.
        for (int i = 0; i < 5; i++) {
            HttpResponse<String> invite = invite(i % 2 == 0 ? code : code.toLowerCase(Locale.ROOT));
            assertThat(invite.statusCode()).isEqualTo(200);
            assertThat(json.readTree(invite.body()).get("sessionName").asString()).isEqualTo("Dragons of the North");
            assertThat(json.readTree(invite.body()).size()).isEqualTo(1); // nothing else of the campaign
        }

        // Wrong codes count, a code too long to be one too, and then the lookups and joining both wait.
        assertThat(invite("NOSUCH01").statusCode()).isEqualTo(404);
        assertThat(invite("NOSUCH02").statusCode()).isEqualTo(404);
        assertThat(invite("X".repeat(40)).statusCode()).isEqualTo(404);
        assertThat(invite(code).statusCode()).isEqualTo(429);
        assertThat(join(code).statusCode()).isEqualTo(429);
    }

    private String createCampaign(String name) throws Exception {
        HttpResponse<String> created = http.send(HttpRequest.newBuilder(uri("/api/sessions"))
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(
                                "{\"sessionName\":\"" + name + "\",\"displayName\":\"GM\"}")).build(),
                HttpResponse.BodyHandlers.ofString());
        assertThat(created.statusCode()).isEqualTo(200);
        return json.readTree(created.body()).get("joinCode").asString();
    }

    private HttpResponse<String> invite(String code) throws Exception {
        return stranger.send(HttpRequest.newBuilder(uri("/api/sessions/invite/" + code)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> join(String code) throws Exception {
        return http.send(HttpRequest.newBuilder(uri("/api/sessions/join"))
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(
                                "{\"joinCode\":\"" + code + "\",\"displayName\":\"Alice\"}")).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }

    private String xsrf() throws Exception {
        http.send(HttpRequest.newBuilder(uri("/api/auth/status")).build(), HttpResponse.BodyHandlers.discarding());
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
    }
}
