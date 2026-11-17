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

/** Guessing join codes over HTTP: after a few wrong codes the address must wait, even with a right one. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "rrpg.join.max-failures=3")
class JoinThrottleHttpTests {

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

    @Test
    void wrongCodesAreLimited() throws Exception {
        HttpResponse<String> created = post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        assertThat(created.statusCode()).isEqualTo(200);
        String code = json.readTree(created.body()).get("joinCode").asString();

        // A right code is never counted.
        for (int i = 0; i < 5; i++) {
            assertThat(join(code).statusCode()).isEqualTo(200);
        }
        for (int i = 0; i < 3; i++) {
            assertThat(join("WRONG" + i).statusCode()).isEqualTo(404);
        }
        assertThat(join("WRONG9").statusCode()).isEqualTo(429);
        assertThat(join(code).statusCode()).isEqualTo(429);
    }

    private HttpResponse<String> join(String code) throws Exception {
        return post("/api/sessions/join", "{\"joinCode\":\"" + code + "\",\"displayName\":\"Alice\"}");
    }

    private HttpResponse<String> post(String path, String body) throws Exception {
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
