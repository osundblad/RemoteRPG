package se.eris.rrpg.remoterpg;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.web.WebAttributes;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.service.Users;

import java.io.IOException;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.net.CookieManager;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A whole sign-in with Discord, as a browser makes it, against a stand-in for Discord's token and user endpoints: a
 * blocked user's ends on the home page with {@code denied} in its hash route, which the home page turns into "That
 * account is blocked" (before the hash, the app's first navigation dropped it, and blocked users were told nothing).
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "GOOGLE_CLIENT_ID=google-test", "GOOGLE_CLIENT_SECRET=google-secret",
        "DISCORD_CLIENT_ID=discord-test", "DISCORD_CLIENT_SECRET=discord-secret"})
@ActiveProfiles("prod")
class BlockedSignInHttpTests {

    /** The Discord account the stand-in says signed in: its id. */
    private static final AtomicReference<String> SIGNED_IN = new AtomicReference<>();
    private static final HttpServer DISCORD = discord();

    private static HttpServer discord() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            server.createContext("/token", exchange -> answer(exchange,
                    "{\"access_token\":\"t\",\"token_type\":\"Bearer\",\"expires_in\":3600}"));
            server.createContext("/me", exchange -> answer(exchange, "{\"id\":\"" + SIGNED_IN.get()
                    + "\",\"email\":\"" + SIGNED_IN.get() + "@example.com\",\"verified\":true,\"username\":\"someone\"}"));
            server.start();
            return server;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static void answer(HttpExchange exchange, String json) throws IOException {
        exchange.getRequestBody().readAllBytes();
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(200, body.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(body);
        }
    }

    @DynamicPropertySource
    static void discordAddresses(DynamicPropertyRegistry registry) {
        String base = "http://localhost:" + DISCORD.getAddress().getPort();
        registry.add("spring.security.oauth2.client.provider.discord.token-uri", () -> base + "/token");
        registry.add("spring.security.oauth2.client.provider.discord.user-info-uri", () -> base + "/me");
    }

    @AfterAll
    static void stopDiscord() {
        DISCORD.stop(0);
    }

    @LocalServerPort
    int port;
    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    JdbcTemplate jdbc;

    /**
     * Signs in with Discord as the account with the id, the way a browser does: starts the sign-in here, and comes
     * back from Discord with a code and the sign-in's state. Where the server sends the browser then, as the browser
     * reads it: against the address it asked (Spring Boot 4.2 sends the place relative to it, 4.1 sent it whole).
     */
    private String signInWithDiscord(String id) throws IOException, InterruptedException {
        return signInWithDiscord(id, HttpClient.newBuilder().cookieHandler(new CookieManager()).build());
    }

    /** {@link #signInWithDiscord(String)} on the browser, which keeps its cookies. */
    private String signInWithDiscord(String id, HttpClient browser) throws IOException, InterruptedException {
        SIGNED_IN.set(id);
        String toDiscord = browser.send(HttpRequest.newBuilder(uri("/oauth2/authorization/discord")).build(),
                HttpResponse.BodyHandlers.discarding()).headers().firstValue("Location").orElseThrow();
        Matcher state = Pattern.compile("[?&]state=([^&]+)").matcher(toDiscord);
        assertThat(state.find()).as("the sign-in's state in " + toDiscord).isTrue();
        URI back = uri("/login/oauth2/code/discord?code=abc&state="
                + URLDecoder.decode(state.group(1), StandardCharsets.UTF_8));
        return back.resolve(browser.send(HttpRequest.newBuilder(back).build(), HttpResponse.BodyHandlers.discarding())
                .headers().firstValue("Location").orElseThrow()).toString();
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }

    @Test
    void aBlockedUsersSignInEndsOnTheHomePageSayingSo() throws Exception {
        users.signedIn(new Users.Account(SignInProvider.DISCORD, "d-blocked", "d-blocked@example.com", true, "Blocked"),
                null);
        AppUser user = identities.findByProviderAndSubject(SignInProvider.DISCORD, "d-blocked")
                .flatMap(identity -> repository.findById(identity.getUserId())).orElseThrow();
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);

        assertThat(signInWithDiscord("d-blocked")).isEqualTo(uri("/#/?denied").toString());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM SPRING_SESSION_ATTRIBUTES WHERE ATTRIBUTE_NAME = ?",
                Integer.class, WebAttributes.AUTHENTICATION_EXCEPTION)).as("the refusal kept in the session").isZero();
    }

    /**
     * The sign-in, and the sign-in under way before it, are kept in the session as JSON
     * ({@code SessionAttributeJson}), and the next request reads the sign-in back.
     */
    @Test
    void aSignInIsKeptAsJson_andTheNextRequestReadsItBack() throws Exception {
        HttpClient browser = HttpClient.newBuilder().cookieHandler(new CookieManager()).build();

        assertThat(signInWithDiscord("d-kept", browser)).isEqualTo(uri("/").toString());

        String status = browser.send(HttpRequest.newBuilder(uri("/api/auth/status")).build(),
                HttpResponse.BodyHandlers.ofString()).body();
        assertThat(status).contains("\"email\":\"d-kept@example.com\"");
        assertThat(jdbc.queryForList("SELECT DISTINCT get_byte(ATTRIBUTE_BYTES, 0) FROM SPRING_SESSION_ATTRIBUTES",
                Integer.class)).as("the first byte of every attribute").containsOnly((int) '{');
    }

    /**
     * A sign-in asked for under "Ways to sign in...", to be added or made once more, that is another account's: the
     * home page is told which, and the browser stays signed in as it was.
     */
    @Test
    void aSignInThatIsNotWhatWasAskedForEndsOnTheHomePageSayingSo() throws Exception {
        signInWithDiscord("d-theirs");
        CookieManager cookies = new CookieManager();
        HttpClient browser = HttpClient.newBuilder().cookieHandler(cookies).build();
        signInWithDiscord("d-mine", browser);
        UUID mine = identities.findByProviderAndSubject(SignInProvider.DISCORD, "d-mine").orElseThrow().getId();

        ask("/api/auth/link", browser, cookies);
        assertThat(signInWithDiscord("d-theirs", browser)).isEqualTo(uri("/#/?refused=taken").toString());
        ask("/api/auth/link?again=" + mine, browser, cookies);
        assertThat(signInWithDiscord("d-theirs", browser)).isEqualTo(uri("/#/?refused=different").toString());

        assertThat(status(browser)).contains("\"email\":\"d-mine@example.com\"");
    }

    /**
     * An account that has as many ways to sign in as it may: one more is refused, whether it was asked for or has its
     * email, and never as if its user were blocked.
     */
    @Test
    void oneMoreThanAnAccountMayHaveEndsOnTheHomePageSayingSo() throws Exception {
        CookieManager cookies = new CookieManager();
        HttpClient browser = HttpClient.newBuilder().cookieHandler(cookies).build();
        signInWithDiscord("d-full", browser);
        UUID user = identities.findByProviderAndSubject(SignInProvider.DISCORD, "d-full").orElseThrow().getUserId();
        users.signedIn(new Users.Account(SignInProvider.GOOGLE, "g-full", "d-same@example.com", true, "Full"), user);
        for (int n = 0; n < 3; n++) {
            users.signedIn(new Users.Account(SignInProvider.TELEGRAM, "t-full-" + n, null, false, "Full"), user);
        }

        ask("/api/auth/link", browser, cookies);
        assertThat(signInWithDiscord("d-sixth", browser)).isEqualTo(uri("/#/?refused=full").toString());
        assertThat(status(browser)).contains("\"userId\":\"" + user + "\"");
        assertThat(signInWithDiscord("d-same")).isEqualTo(uri("/#/?refused=email-full").toString());
    }

    /** A blocked user is told so, not to have an admin make room, also when their account is full. */
    @Test
    void aBlockedUserWithAsManyAsThereMayBeIsSaidToBeBlocked() throws Exception {
        String email = "d-blocked-full@example.com";
        users.signedIn(new Users.Account(SignInProvider.DISCORD, "d-first", email, true, "Blocked"), null);
        UUID id = identities.findByProviderAndSubject(SignInProvider.DISCORD, "d-first").orElseThrow().getUserId();
        AppUser user = repository.findById(id).orElseThrow();
        user.setStatus(UserStatus.BLOCKED);
        repository.save(user);
        for (int n = 0; n < 4; n++) {
            users.signedIn(new Users.Account(SignInProvider.GOOGLE, "g-blocked-" + n, email, true, "Blocked"), null);
        }

        assertThat(signInWithDiscord("d-blocked-full")).isEqualTo(uri("/#/?denied").toString());
        assertThat(identities.findByUserIdIn(List.of(id))).hasSize(5);
    }

    /** Asks the server, as the home page does, for the browser's next sign-in to be added or made once more. */
    private void ask(String path, HttpClient browser, CookieManager cookies) throws Exception {
        status(browser);
        String token = cookies.getCookieStore().getCookies().stream()
                .filter(cookie -> cookie.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
        assertThat(browser.send(HttpRequest.newBuilder(uri(path)).header("X-XSRF-TOKEN", token)
                .POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.discarding())
                .statusCode()).isBetween(200, 204);
    }

    private String status(HttpClient browser) throws Exception {
        return browser.send(HttpRequest.newBuilder(uri("/api/auth/status")).build(),
                HttpResponse.BodyHandlers.ofString()).body();
    }

    @Test
    void anyoneElsesSignInEndsOnTheHomePage() throws Exception {
        assertThat(signInWithDiscord("d-new")).isEqualTo(uri("/").toString());
    }
}
