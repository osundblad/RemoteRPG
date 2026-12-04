package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Locale;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The page an invite link opens names the campaign before joining: open to anybody with the code, and counted like
 * joining when the code is wrong, so it cannot be used to guess codes. With the low limit of
 * {@link JoinThrottledTest}, which counts each browser by itself.
 */
@JoinThrottledTest
class InviteHttpTests {

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private HttpTestClient browser;
    /** Someone else, who has not been to the site before: no session, no cookies. */
    private final HttpClient stranger = HttpClient.newHttpClient();

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
    }

    @Test
    void namesTheCampaignOfARightCodeToAnybodyAndCountsOnlyWrongOnes() throws Exception {
        String code = createCampaign("Dragons of the North");

        // Any number of lookups with a right code, in any case and to somebody without a session, count for nothing.
        for (int i = 0; i < 5; i++) {
            HttpResponse<String> invite = strangersInvite(i % 2 == 0 ? code : code.toLowerCase(Locale.ROOT));
            assertThat(invite.statusCode()).isEqualTo(200);
            assertThat(json.readTree(invite.body()).get("sessionName").asString()).isEqualTo("Dragons of the North");
            assertThat(json.readTree(invite.body()).size()).isEqualTo(1); // nothing else of the campaign
        }
        // Nor do they for a browser, which then still has all its tries.
        for (int i = 0; i < 5; i++) {
            assertThat(invite(code).statusCode()).isEqualTo(200);
        }

        // A lookup without a code is refused, and counts for nothing either.
        assertThat(browser.get("/api/sessions/invite").statusCode()).isEqualTo(400);

        // Wrong codes count, a code too long to be one too, and then the lookups and joining both wait.
        assertThat(invite("NOSUCH01").statusCode()).isEqualTo(404);
        assertThat(invite("NOSUCH02").statusCode()).isEqualTo(404);
        assertThat(invite("X".repeat(40)).statusCode()).isEqualTo(404);
        assertThat(invite(code).statusCode()).isEqualTo(429);
        assertThat(join(code).statusCode()).isEqualTo(429);
    }

    private String createCampaign(String name) throws Exception {
        HttpResponse<String> created = browser.post("/api/sessions",
                "{\"sessionName\":\"" + name + "\",\"displayName\":\"GM\"}");
        assertThat(created.statusCode()).isEqualTo(200);
        return json.readTree(created.body()).get("joinCode").asString();
    }

    /** The invite's page as the browser opens it: counted by who the browser is known as, its campaign login. */
    private HttpResponse<String> invite(String code) throws Exception {
        return browser.get("/api/sessions/invite?code=" + code);
    }

    private HttpResponse<String> strangersInvite(String code) throws Exception {
        return stranger.send(HttpRequest.newBuilder(browser.uri("/api/sessions/invite?code=" + code)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> join(String code) throws Exception {
        return browser.post("/api/sessions/join", "{\"joinCode\":\"" + code + "\",\"displayName\":\"Alice\"}");
    }
}
