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
import java.time.Instant;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/** Signing in with Telegram over HTTP: what Telegram's login page gives is posted, and the browser is signed in. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"rrpg.auth.require-google-login=true", "rrpg.auth.telegram.bot-token=123456:test-secret"})
class TelegramSignInHttpTests {

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

    private JsonNode status() throws Exception {
        return json.readTree(http.send(HttpRequest.newBuilder(uri("/api/auth/status")).build(),
                HttpResponse.BodyHandlers.ofString()).body());
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }

    private int post(Map<String, Object> fields) throws Exception {
        status(); // hands out the CSRF cookie
        String xsrf = cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
        return http.send(HttpRequest.newBuilder(uri("/api/auth/telegram"))
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", xsrf)
                        .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(fields))).build(),
                HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    @Test
    void offersTelegramAndSignsInWithIt() throws Exception {
        JsonNode before = status();
        assertThat(before.get("providers").toString()).contains("GOOGLE").contains("TELEGRAM")
                .doesNotContain("DISCORD");
        assertThat(before.get("telegramBotId").asString()).isEqualTo("123456");
        assertThat(before.get("role").isNull()).isTrue();

        assertThat(post(signedByTelegram("123456:test-secret", Instant.now()))).isEqualTo(200);

        JsonNode after = status();
        assertThat(after.get("role").asString()).isEqualTo("PENDING");
        assertThat(after.get("email").asString()).isEqualTo("Åsa");
    }

    @Test
    void refusesWhatTelegramDidNotSign() throws Exception {
        Map<String, Object> forged = signedByTelegram("123456:guessed", Instant.now());

        assertThat(post(forged)).isEqualTo(401);
        assertThat(status().get("role").isNull()).isTrue();
    }
}
