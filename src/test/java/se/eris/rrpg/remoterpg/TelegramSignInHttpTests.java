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
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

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

    private String xsrf() throws Exception {
        status(); // hands out the CSRF cookie
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
    }

    private HttpResponse<String> postJson(String path, Object body) throws Exception {
        return http.send(HttpRequest.newBuilder(uri(path))
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    /** Starts a sign-in with Telegram on this browser, as the home page does: the nonce to complete it with. */
    private String start() throws Exception {
        HttpResponse<String> response = postJson("/api/auth/telegram/start", Map.of());
        assertThat(response.statusCode()).isEqualTo(200);
        return json.readTree(response.body()).get("nonce").asString();
    }

    /** Posts what Telegram's login page gave, with the nonce, as telegram-login.html does. */
    private int post(String nonce, Map<String, Object> fields) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("nonce", nonce);
        body.put("result", fields);
        return postJson("/api/auth/telegram", body).statusCode();
    }

    @Test
    void offersTelegramAndSignsInWithIt() throws Exception {
        JsonNode before = status();
        assertThat(before.get("providers").toString()).contains("GOOGLE").contains("TELEGRAM")
                .doesNotContain("DISCORD");
        assertThat(before.get("telegramBotId").asString()).isEqualTo("123456");
        assertThat(before.get("role").isNull()).isTrue();

        assertThat(post(start(), signedByTelegram("123456:test-secret", Instant.now()))).isEqualTo(200);

        JsonNode after = status();
        assertThat(after.get("role").asString()).isEqualTo("PENDING");
        assertThat(after.get("email").asString()).isEqualTo("Åsa");
    }

    @Test
    void refusesWhatTelegramDidNotSign() throws Exception {
        Map<String, Object> forged = signedByTelegram("123456:guessed", Instant.now());

        assertThat(post(start(), forged)).isEqualTo(401);
        assertThat(status().get("role").isNull()).isTrue();
    }

    /**
     * Someone sends a link to the return page with their own Telegram sign-in in it: on a browser that did not start a
     * sign-in it signs nobody in, so it cannot make their Telegram account a way in to the account signed in there.
     */
    @Test
    void refusesASignInThisBrowserDidNotStart() throws Exception {
        Map<String, Object> theirs = signedByTelegram("123456:test-secret", Instant.now());

        assertThat(post(null, theirs)).isEqualTo(401);
        assertThat(post("made-up", theirs)).isEqualTo(401);
        assertThat(status().get("role").isNull()).isTrue();
    }

    @Test
    void refusesANonceStartedOnAnotherBrowser() throws Exception {
        TelegramSignInHttpTests other = new TelegramSignInHttpTests();
        other.port = port;
        String theirNonce = other.start();
        start(); // this browser started one of its own too

        assertThat(post(theirNonce, signedByTelegram("123456:test-secret", Instant.now()))).isEqualTo(401);
        assertThat(status().get("role").isNull()).isTrue();
    }

    @Test
    void completesASignInOnlyOnce() throws Exception {
        String nonce = start();
        Map<String, Object> fields = signedByTelegram("123456:test-secret", Instant.now());
        assertThat(post(nonce, fields)).isEqualTo(200);

        assertThat(post(nonce, fields)).isEqualTo(401);
    }

    /** Signs this browser in with a Telegram account of its own id and name. */
    private void signIn(long id, String name) throws Exception {
        assertThat(post(start(), signedByTelegram("123456:test-secret", Instant.now(), id, name))).isEqualTo(200);
    }

    private static long uniqueId() {
        return System.nanoTime();
    }

    /**
     * On a shared computer the next person signs in with an account the site has not seen: it is an account of its
     * own, not another way into the account of whoever signed in there before.
     */
    @Test
    void aNewSignInOnABrowserSomebodyIsSignedInOnIsAnAccountOfItsOwn() throws Exception {
        signIn(uniqueId(), "First");
        assertThat(status().get("displayName").asString()).startsWith("First");

        signIn(uniqueId(), "Second");

        assertThat(status().get("displayName").asString()).startsWith("Second");
    }

    @Test
    void aSignInIsAddedToTheAccountOnlyWhenItsUserAsks() throws Exception {
        signIn(uniqueId(), "Owner");
        String owner = status().get("displayName").asString();

        assertThat(postJson("/api/auth/link", Map.of()).statusCode()).isEqualTo(200);
        signIn(uniqueId(), "Phone");

        assertThat(status().get("displayName").asString()).isEqualTo(owner);
    }

    /** The admin page knows the viewer's own row by it, which their email or name cannot tell for sure. */
    @Test
    void theStatusNamesTheSignedInUserById() throws Exception {
        long telegramId = uniqueId();
        signIn(telegramId, "Ida");
        UUID ida = UUID.fromString(status().get("userId").asString());

        signIn(uniqueId(), "Other");
        UUID other = UUID.fromString(status().get("userId").asString());
        signIn(telegramId, "Ida");

        assertThat(other).isNotEqualTo(ida);
        assertThat(UUID.fromString(status().get("userId").asString())).isEqualTo(ida);
        assertThat(postJson("/api/auth/sign-out", Map.of()).statusCode()).isEqualTo(200);
        assertThat(status().get("userId").isNull()).isTrue();
    }

    @Test
    void askingToAddASignInNeedsSomebodySignedIn() throws Exception {
        assertThat(postJson("/api/auth/link", Map.of()).statusCode()).isEqualTo(401);
    }

    @Test
    void signingOutEndsTheSignInOnThisBrowser() throws Exception {
        signIn(uniqueId(), "Leaving");
        assertThat(status().get("role").isNull()).isFalse();

        assertThat(postJson("/api/auth/sign-out", Map.of()).statusCode()).isEqualTo(200);

        assertThat(status().get("role").isNull()).isTrue();
    }
}
