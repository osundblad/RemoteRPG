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

    /** A browser of its own: its own cookies, so its own CSRF cookie. */
    private final class Browser {
        private final CookieManager cookies = new CookieManager();
        private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

        HttpResponse<String> join(String code) throws Exception {
            return post("/api/sessions/join", "{\"joinCode\":\"" + code + "\",\"displayName\":\"Alice\"}");
        }

        HttpResponse<String> post(String path, String body) throws Exception {
            return http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                            .header("Content-Type", "application/json")
                            .header("X-XSRF-TOKEN", xsrf())
                            .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                    HttpResponse.BodyHandlers.ofString());
        }

        private String xsrf() throws Exception {
            http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/auth/status")).build(),
                    HttpResponse.BodyHandlers.discarding());
            return cookies.getCookieStore().getCookies().stream()
                    .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
        }
    }

    @Test
    void wrongCodesAreLimitedPerBrowser() throws Exception {
        Browser guesser = new Browser();
        HttpResponse<String> created = guesser.post("/api/sessions",
                "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        assertThat(created.statusCode()).isEqualTo(200);
        String code = json.readTree(created.body()).get("joinCode").asString();

        // A right code is never counted.
        for (int i = 0; i < 5; i++) {
            assertThat(guesser.join(code).statusCode()).isEqualTo(200);
        }
        for (int i = 0; i < 3; i++) {
            assertThat(guesser.join("WRONG" + i).statusCode()).isEqualTo(404);
        }
        assertThat(guesser.join("WRONG9").statusCode()).isEqualTo(429);
        assertThat(guesser.join(code).statusCode()).isEqualTo(429);

        // Another browser behind the same, shared, address still joins
        assertThat(new Browser().join(code).statusCode()).isEqualTo(200);
    }
}
