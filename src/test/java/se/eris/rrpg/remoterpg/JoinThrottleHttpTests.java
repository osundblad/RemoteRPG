package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Guessing join codes over HTTP: after a few wrong codes the browser must wait, even with a right one. Here every
 * browser comes from the same address, configured as shared (as Docker Desktop's gateway is in production), so the
 * others are not held up by one browser's guesses.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"rrpg.join.max-failures=3", "rrpg.join.shared-addresses=127.0.0.1,0:0:0:0:0:0:0:1"})
class JoinThrottleHttpTests {

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();

    /** Joins with the code on the browser: each has cookies of its own, so a CSRF cookie of its own. */
    private static HttpResponse<String> join(HttpTestClient browser, String code) throws Exception {
        return browser.post("/api/sessions/join", "{\"joinCode\":\"" + code + "\",\"displayName\":\"Alice\"}");
    }

    @Test
    void wrongCodesAreLimitedPerBrowser() throws Exception {
        HttpTestClient guesser = new HttpTestClient(port);
        HttpResponse<String> created = guesser.post("/api/sessions",
                "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        assertThat(created.statusCode()).isEqualTo(200);
        String code = json.readTree(created.body()).get("joinCode").asString();

        // A right code is never counted.
        for (int i = 0; i < 5; i++) {
            assertThat(join(guesser, code).statusCode()).isEqualTo(200);
        }
        for (int i = 0; i < 3; i++) {
            assertThat(join(guesser, "WRONG" + i).statusCode()).isEqualTo(404);
        }
        assertThat(join(guesser, "WRONG9").statusCode()).isEqualTo(429);
        assertThat(join(guesser, code).statusCode()).isEqualTo(429);

        // Another browser behind the same, shared, address still joins
        assertThat(join(new HttpTestClient(port), code).statusCode()).isEqualTo(200);
    }

    /**
     * A browser with a campaign login is counted by its login, not by its cookie (which the server's limit counts
     * from it, and which it may change): a new cookie does not give it more tries, as it would a browser nobody is
     * known on.
     */
    @Test
    void aBrowserWithALoginIsCountedByItsLogin_whateverItsCookie() throws Exception {
        HttpTestClient gm = new HttpTestClient(port);
        assertThat(gm.post("/api/sessions", "{\"sessionName\":\"Known\",\"displayName\":\"GM\"}").statusCode())
                .isEqualTo(200);
        HttpTestClient stranger = new HttpTestClient(port);

        for (int i = 0; i < 4; i++) {
            stranger.forget("XSRF-TOKEN");
            assertThat(join(stranger, "WRONG" + i).statusCode()).as("a stranger with a new cookie").isEqualTo(404);
        }
        for (int i = 0; i < 3; i++) {
            gm.forget("XSRF-TOKEN");
            assertThat(join(gm, "WRONG" + i).statusCode()).isEqualTo(404);
        }
        gm.forget("XSRF-TOKEN");
        assertThat(join(gm, "WRONG9").statusCode()).as("the same login with a new cookie").isEqualTo(429);
    }
}
