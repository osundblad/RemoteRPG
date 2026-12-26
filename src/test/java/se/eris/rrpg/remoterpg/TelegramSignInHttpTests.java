package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.session.Session;
import org.springframework.session.FindByIndexNameSessionRepository;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.service.Users;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpClient;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/** Signing in with Telegram over HTTP: what Telegram's login page gives is posted, and the browser is signed in. */
@SignInRequiredTest
class TelegramSignInHttpTests {

    @LocalServerPort
    int port;
    @Autowired
    FindByIndexNameSessionRepository<? extends Session> httpSessions;
    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;

    private final ObjectMapper json = new ObjectMapper();
    private HttpTestClient browser;

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
    }

    private JsonNode status() throws Exception {
        return HttpTestClient.json(browser.get("/api/auth/status"));
    }

    private HttpResponse<String> postJson(String path, Object body) throws Exception {
        return browser.post(path, json.writeValueAsString(body));
    }

    /** Starts a sign-in with Telegram on this browser, as the home page does: the nonce to complete it with. */
    private String start() throws Exception {
        return start(browser);
    }

    /** Starts a sign-in with Telegram on the browser: the nonce to complete it with. */
    private String start(HttpTestClient on) throws Exception {
        HttpResponse<String> response = on.post("/api/auth/telegram/start", json.writeValueAsString(Map.of()));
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
        // No Google or Discord client in this context: Telegram is the only way offered
        assertThat(before.get("providers").toString()).isEqualTo("[\"TELEGRAM\"]");
        assertThat(before.get("signInMethods").toString()).isEqualTo("[]");
        assertThat(before.get("telegramBotId").asString()).isEqualTo("123456");
        assertThat(before.get("role").isNull()).isTrue();

        assertThat(post(start(), signedByTelegram("123456:test-secret", Instant.now()))).isEqualTo(200);

        JsonNode after = status();
        assertThat(after.get("role").asString()).isEqualTo("PENDING");
        assertThat(after.get("email").asString()).isEqualTo("Åsa");
        assertThat(after.get("signInMethods").toString()).as("the home page offers the others")
                .isEqualTo("[\"TELEGRAM\"]");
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
        String theirNonce = start(new HttpTestClient(port));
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

    /** A blocked user's sign-in is refused with 403, which telegram-login.js turns into "This account is blocked". */
    @Test
    void refusesABlockedUser() throws Exception {
        long id = uniqueId();
        users.signedIn(new Users.Account(SignInProvider.TELEGRAM, String.valueOf(id), null, false, "Blocked"), null);
        AppUser user = identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(id))
                .flatMap(identity -> repository.findById(identity.getUserId())).orElseThrow();
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);

        assertThat(post(start(), signedByTelegram("123456:test-secret", Instant.now(), id, "Blocked")))
                .isEqualTo(403);
        assertThat(status().get("role").isNull()).isTrue();
    }

    /** Signs this browser in with a Telegram account of its own id and name. */
    private void signIn(long id, String name) throws Exception {
        assertThat(post(start(), signedByTelegram("123456:test-secret", Instant.now(), id, name))).isEqualTo(200);
    }

    private static long uniqueId() {
        return UniqueIds.next();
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

    /**
     * On a shared computer the next person signs in without the one before signing out: the HTTP session gets a new
     * id, so a copy of its cookie from before, which whoever used the browser then may have kept, holds no sign-in of
     * the next person.
     */
    @Test
    void aCookieCopiedBeforeTheNextSignInHoldsNoneOfIt() throws Exception {
        signIn(uniqueId(), "First");
        String copied = browser.cookie("SESSION");

        signIn(uniqueId(), "Second");

        assertThat(browser.cookie("SESSION")).isNotEqualTo(copied);
        HttpResponse<String> withTheCopy = HttpClient.newHttpClient().send(browser.request("/api/auth/status")
                .header("Cookie", "SESSION=" + copied).GET().build(), HttpResponse.BodyHandlers.ofString());
        assertThat(json.readTree(withTheCopy.body()).get("displayName").isNull()).isTrue();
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

    /** 409 with the reason, not 403, which the page turns into "This account is blocked". */
    @Test
    void oneMoreThanAnAccountMayHaveIsRefusedWithTheReason() throws Exception {
        signIn(uniqueId(), "Full");
        UUID user = UUID.fromString(status().get("userId").asString());
        for (int n = 0; n < 4; n++) {
            users.signedIn(new Users.Account(SignInProvider.TELEGRAM, String.valueOf(uniqueId()), null, false, "Full"),
                    user);
        }

        assertThat(postJson("/api/auth/link", Map.of()).statusCode()).isEqualTo(200);
        assertThat(post(start(), signedByTelegram("123456:test-secret", Instant.now(), uniqueId(), "Sixth")))
                .isEqualTo(409);

        assertThat(status().get("userId").asString()).isEqualTo(user.toString());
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

    /** The HTTP session of this browser, as kept in the database. */
    private Session httpSession() {
        String id = new String(Base64.getDecoder().decode(browser.cookie("SESSION")), StandardCharsets.UTF_8);
        return httpSessions.findById(id);
    }

    /**
     * Anybody can start a sign-in, which makes an HTTP session: it is kept 30 minutes while unused, not the 12 hours
     * of one that a sign-in is kept in.
     */
    @Test
    void aSessionIsKeptLongOnlyOnceSignedIn() throws Exception {
        String nonce = start();
        assertThat(httpSession().getMaxInactiveInterval()).isEqualTo(Duration.ofMinutes(30));

        assertThat(post(nonce, signedByTelegram("123456:test-secret", Instant.now(), uniqueId(), "Kept")))
                .isEqualTo(200);

        assertThat(httpSession().getMaxInactiveInterval()).isEqualTo(Duration.ofHours(12));
    }

    /** Only what Telegram signs is read: anything else in the result is left out, however large, and not built. */
    @Test
    void whatTelegramDoesNotSendIsLeftOut() throws Exception {
        Map<String, Object> fields = new HashMap<>(signedByTelegram("123456:test-secret", Instant.now(),
                uniqueId(), "Extra"));
        fields.put("admin", Map.of("nested", List.of(List.of(List.of("deep")))));

        assertThat(post(start(), fields)).isEqualTo(200);
        assertThat(status().get("displayName").asString()).startsWith("Extra");
    }

    /**
     * Every field Telegram signs is read by the name Telegram gives it (here the last name and the photo besides those
     * of every sign-in): one read otherwise would be left out of what is checked, which then is not what Telegram
     * signed.
     */
    @Test
    void everyFieldTelegramSignsIsRead() throws Exception {
        Map<String, Object> fields = signedByTelegram("123456:test-secret", Map.of("id", uniqueId(),
                "first_name", "Ann", "last_name", "Berg", "username", "ann_b",
                "photo_url", "https://t.me/i/userpic/320/ann.jpg", "auth_date", Instant.now().getEpochSecond()));

        assertThat(post(start(), fields)).isEqualTo(200);
        assertThat(status().get("displayName").asString()).startsWith("Ann Berg");
    }

    /** The routes open to anybody take small bodies only: a large one is refused before anything reads it. */
    @Test
    void aLargeBodyToARouteOpenToAnybodyIsRefused() throws Exception {
        Map<String, Object> fields = new HashMap<>(signedByTelegram("123456:test-secret", Instant.now()));
        fields.put("padding", "x".repeat(20_000));

        HttpResponse<String> refused = postJson("/api/auth/telegram", Map.of("nonce", start(), "result", fields));

        assertThat(refused.statusCode()).isEqualTo(413);
    }

    /**
     * The WebSocket is a campaign's: a browser signed in, but not logged in to a campaign, cannot open one (the app
     * always connects as a campaign login). Without even a sign-in it is asked to sign in.
     */
    @Test
    void aSignInWithoutACampaignLoginOpensNoWebSocket() throws Exception {
        assertThat(browser.get("/ws").statusCode()).isEqualTo(401);

        signIn(uniqueId(), "Socketless");

        assertThat(browser.get("/ws").statusCode()).isEqualTo(403);
    }

    @Test
    void signingOutEndsTheSignInOnThisBrowser() throws Exception {
        signIn(uniqueId(), "Leaving");
        assertThat(status().get("role").isNull()).isFalse();

        assertThat(postJson("/api/auth/sign-out", Map.of()).statusCode()).isEqualTo(200);

        assertThat(status().get("role").isNull()).isTrue();
    }
}
