package se.eris.rrpg.remoterpg;

import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.boot.context.properties.source.ConfigurationPropertySources;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.env.SystemEnvironmentPropertySource;
import org.springframework.http.HttpMethod;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import tools.jackson.databind.JsonNode;

import java.net.URLEncoder;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;


/**
 * The development-only sign-in (see {@link DevSignInConfiguration}), with the settings of its {@code dev-sign-in}
 * profile: each made-up user signs in with the role they are meant to have, and signing out makes a guest again.
 */
@Import({TestcontainersConfiguration.class, DevSignInConfiguration.class, MockMvcAsServed.class})
@AutoConfigureMockMvc
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "rrpg.dev.sign-in-key=" + DevSignInTests.KEY)
@ActiveProfiles("dev-sign-in")
class DevSignInTests {

    /** This run's key, as dev:local makes one and puts it in the address it opens. */
    static final String KEY = "0123456789abcdef";
    private static final Pattern CSRF = Pattern.compile("name=\"_csrf\" value=\"([^\"]+)\"");

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository users;
    @Autowired
    MockMvc mvc;
    @Autowired
    DevSignInConfiguration.RunKey runKey;

    private HttpTestClient browser;

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
        // Each test as a new run of dev:local: the key not yet spent.
        runKey.issue(KEY);
    }

    @Test
    void eachMadeUpUserSignsInWithTheirRole_andSigningOutMakesAGuest() throws Exception {
        assertThat(page()).contains("Not signed in", "Sigrid", "Ada", "Ulla", "Pelle");

        assertThat(signIn("superadmin").statusCode()).isEqualTo(303);
        JsonNode superadmin = status();
        assertThat(superadmin.get("role").asString()).isEqualTo("SUPERADMIN");
        assertThat(superadmin.get("displayName").asString()).isEqualTo("Sigrid");
        assertThat(page()).contains("Signed in as <strong>superadmin@dev.test</strong>");

        signIn("admin");
        assertThat(status().get("role").asString()).isEqualTo("ADMIN");
        signIn("user");
        assertThat(status().get("role").asString()).isEqualTo("USER");
        signIn("pending");
        assertThat(status().get("role").asString()).isEqualTo("PENDING");
        assertThat(status().get("canHost").asBoolean()).isFalse();

        assertThat(post("/api/auth/dev/sign-out", "").statusCode()).isEqualTo(303);
        assertThat(status().get("role").isNull()).isTrue();
        assertThat(signIn("nobody").statusCode()).isEqualTo(400);
    }

    /**
     * Which build runs (from the build info Maven writes into target/classes, see pom.xml) is told to approved users
     * only: not to a user waiting for approval, whose account anybody can make, nor after signing out.
     */
    @Test
    void onlyApprovedUsersAreToldWhichBuildRuns() throws Exception {
        for (String approved : new String[]{"superadmin", "admin", "user"}) {
            assertThat(signIn(approved).statusCode()).as(approved).isEqualTo(303);
            JsonNode told = status();
            // This persona's answer, not the one signed in before (a failed sign-in keeps that one)
            assertThat(told.get("role").asString()).isEqualTo(approved.toUpperCase(Locale.ROOT));
            assertThat(Instant.parse(told.path("version").path("builtAt").asString())).as(approved)
                    .isBetween(Instant.parse("2026-12-15T00:00:00Z"), Instant.now());
        }

        signIn("pending");
        JsonNode waiting = status();
        assertThat(waiting.get("role").asString()).isEqualTo("PENDING");
        assertThat(waiting.get("version").isNull()).isTrue();
        post("/api/auth/dev/sign-out", "");
        JsonNode signedOut = status();
        assertThat(signedOut.get("role").isNull()).isTrue();
        assertThat(signedOut.get("version").isNull()).isTrue();
    }

    /**
     * Who is told is worked out on every request: an approved user whom an admin sets back to waiting is not told on
     * her next one, nor once blocked (which signs her out). The answer, which differs by who asks, is never cached.
     */
    @Test
    void anApprovedUserIsNotToldOnceSetBackToWaitingOrBlocked_andTheAnswerIsNeverCached() throws Exception {
        signIn("user");
        HttpResponse<String> approved = browser.get("/api/auth/status");
        assertThat(HttpTestClient.json(approved).path("version").has("builtAt")).isTrue();
        assertThat(approved.headers().firstValue("Cache-Control")).hasValueSatisfying(
                value -> assertThat(value).contains("no-store"));
        String ulla = "/api/admin/users/" + HttpTestClient.json(approved).path("userId").asString();
        HttpTestClient admin = new HttpTestClient(port);
        signIn(admin, "admin");
        int approvedAgain;
        try {
            assertThat(admin.send("PATCH", ulla, "{\"status\":\"PENDING\"}").statusCode()).isEqualTo(200);
            JsonNode waiting = status();
            assertThat(waiting.get("role").asString()).isEqualTo("PENDING");
            assertThat(waiting.get("version").isNull()).isTrue();

            assertThat(admin.send("PATCH", ulla, "{\"status\":\"BLOCKED\"}").statusCode()).isEqualTo(200);
            JsonNode blocked = status();
            assertThat(blocked.get("role").isNull()).as("signed out").isTrue();
            assertThat(blocked.get("version").isNull()).isTrue();
        } finally {
            // The made-up users are kept between the tests: approved again, as the others expect her.
            approvedAgain = admin.send("PATCH", ulla, "{\"status\":\"APPROVED\"}").statusCode();
        }
        // Checked only once the rest passed, so that a failure above is the one reported
        assertThat(approvedAgain).isEqualTo(200);
    }

    /**
     * Blocking signs the user out on every browser, as deleting the account does, rather than only ignoring her
     * sign-in while she is blocked: once an admin lets her back in, each browser needs her to sign in again.
     */
    @Test
    void blockingSignsTheUserOutOnEveryBrowser_soLettingHerBackInSignsNoneOfThemIn() throws Exception {
        HttpTestClient laptop = new HttpTestClient(port);
        signIn("user");
        signIn(laptop, "user");
        assertThat(status(laptop).get("role").asString()).as("signed in on the other browser too").isEqualTo("USER");
        String ulla = "/api/admin/users/" + status().get("userId").asString();
        HttpTestClient admin = new HttpTestClient(port);
        signIn(admin, "admin");
        int approvedAgain;
        try {
            assertThat(admin.send("PATCH", ulla, "{\"status\":\"BLOCKED\"}").statusCode()).isEqualTo(200);
        } finally {
            approvedAgain = admin.send("PATCH", ulla, "{\"status\":\"APPROVED\"}").statusCode();
        }
        assertThat(approvedAgain).isEqualTo(200);

        assertThat(status().get("role").isNull()).as("this browser").isTrue();
        assertThat(status(laptop).get("role").isNull()).as("the other browser").isTrue();
        signIn("user");
        assertThat(status().get("role").asString()).as("signing in again").isEqualTo("USER");
    }

    /**
     * Only blocking a user signs them out: changing anything else of a user whose status is stored as blocked leaves
     * their browsers be, as for a superadmin, whom nothing stored blocks (an admin renames them here).
     */
    @Test
    void onlyBlockingSignsAUserOut_notChangingTheNameOfOneStoredAsBlocked() throws Exception {
        signIn("superadmin");
        assertThat(status().get("role").asString()).isEqualTo("SUPERADMIN");
        UUID sigrid = UUID.fromString(status().get("userId").asString());
        AppUser stored = users.findById(sigrid).orElseThrow();
        String name = stored.getDisplayName();
        stored.setStatus(UserStatus.BLOCKED);
        users.save(stored);
        HttpTestClient admin = new HttpTestClient(port);
        signIn(admin, "admin");
        try {
            assertThat(admin.send("PATCH", "/api/admin/users/" + sigrid, "{\"displayName\":\"Sigrid Renamed\"}")
                    .statusCode()).isEqualTo(200);
            assertThat(status().get("role").asString()).as("still signed in").isEqualTo("SUPERADMIN");
        } finally {
            // The made-up users are kept between the tests: as before
            AppUser restored = users.findById(sigrid).orElseThrow();
            restored.setDisplayName(name);
            restored.setStatus(UserStatus.APPROVED);
            users.save(restored);
        }
    }

    /**
     * An approved user in no campaign may import one, as they may create one: the archive is read (and here found
     * broken) rather than the request refused. A user still waiting for approval may not.
     */
    @Test
    void anApprovedUserInNoCampaignMayImportOne() throws Exception {
        signIn("user");
        assertThat(importArchive().statusCode()).isEqualTo(400);

        signIn("pending");
        assertThat(importArchive().statusCode()).isEqualTo(403);
    }

    private HttpResponse<String> importArchive() throws Exception {
        String boundary = "rrpg-boundary";
        String body = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"c.rrpg.zip\"\r\n"
                + "Content-Type: application/zip\r\n\r\nnot a zip\r\n--" + boundary + "--\r\n";
        page(); // for the XSRF-TOKEN cookie
        String xsrf = browser.cookie("XSRF-TOKEN");
        return browser.send(browser.request("/api/admin/sessions/import")
                        .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                        .header("X-XSRF-TOKEN", xsrf)
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void signingInNeedsTheCsrfToken() throws Exception {
        HttpResponse<String> response = browser.send(browser.request("/api/auth/dev")
                        .header("Content-Type", "application/x-www-form-urlencoded")
                        .POST(HttpRequest.BodyPublishers.ofString("as=superadmin")).build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(403);
    }

    @Test
    void aLinkWithAsOpensThePageSendingThatUsersFormItself_stillWithTheToken() throws Exception {
        HttpResponse<String> ulla = opened("/api/auth/dev?as=user&key=" + KEY, "none");
        assertThat(ulla.statusCode()).isEqualTo(200);
        assertThat(ulla.headers().firstValue("Content-Security-Policy")).as("the script may run").isEmpty();
        assertThat(ulla.body()).contains("Signing in as Ulla...")
                .contains("<script>document.getElementById('chosen').submit()</script>");
        Matcher chosen = Pattern.compile("<form method=\"post\" action=\"/api/auth/dev\" id=\"chosen\">"
                + "<input type=\"hidden\" name=\"_csrf\" value=\"[^\"]+\"><input type=\"hidden\" name=\"as\""
                + " value=\"([a-z]+)\">").matcher(ulla.body());
        assertThat(chosen.find()).isTrue();
        assertThat(chosen.group(1)).isEqualTo("user");
        assertThat(chosen.find()).as("only one form is sent").isFalse();
        assertThat(status().get("role").isNull()).as("a link alone signs nobody in").isTrue();

        runKey.issue(KEY);
        String guest = opened("/api/auth/dev?as=guest&key=" + KEY, "none").body();
        assertThat(guest).contains("Signing out...")
                .contains("<form method=\"post\" action=\"/api/auth/dev/sign-out\" id=\"chosen\">")
                .contains("<script>");

        String nobody = browser.get("/api/auth/dev?as=%3Cb%3E").body();
        assertThat(nobody).contains("No development user called &lt;b&gt;").doesNotContain("id=\"chosen\"")
                .doesNotContain("<script>");
        assertThat(page()).doesNotContain("id=\"chosen\"").doesNotContain("<script>");
    }

    @Test
    void aLinkMadeElsewhereOnlyMarksThatUsersForm_signingNobodyInOrOutByItself() throws Exception {
        String withKey = "&key=" + KEY;
        // A page of another site, a link in the app itself, a tool without the header, and links without the key
        // (clicked in a mail or a chat, the browser says nothing sent it) or with a wrong one.
        String[][] links = {{withKey, "cross-site"}, {withKey, "same-site"}, {withKey, "same-origin"},
                {withKey, null}, {"", "none"}, {"&key=" + KEY.substring(1), "none"}, {"&key=", "none"}};
        for (String[] link : links) {
            String ulla = opened("/api/auth/dev?as=user" + link[0], link[1]).body();
            assertThat(ulla).as("%s, Sec-Fetch-Site %s", link[0], link[1])
                    .contains("Press Ulla below to sign in as Ulla").contains("id=\"chosen\"")
                    .doesNotContain("<script>");
            String guest = opened("/api/auth/dev?as=guest" + link[0], link[1]).body();
            assertThat(guest).contains("Press Sign out below to sign out").doesNotContain("<script>");
        }
        assertThat(status().get("role").isNull()).isTrue();
        // None of them spent the key: dev:local's own address still works.
        assertThat(opened("/api/auth/dev?as=user" + withKey, "none").body()).contains("Signing in as Ulla...");
    }

    /**
     * The key works once: the address dev:local opened, opened again (copied to a private window, found in the
     * browser's history or in the arguments of the program that opened it), only marks the form, for every user;
     * and the page without a user to send, or with one that does not exist, does not spend it.
     */
    @Test
    void theKeyWorksOnce() throws Exception {
        assertThat(opened("/api/auth/dev?key=" + KEY, "none").body()).doesNotContain("<script>");
        assertThat(opened("/api/auth/dev?as=king&key=" + KEY, "none").body()).doesNotContain("<script>");

        assertThat(opened("/api/auth/dev?as=user&key=" + KEY, "none").body()).contains("Signing in as Ulla...")
                .contains("<script>");
        for (String as : new String[] {"user", "admin", "guest"}) {
            assertThat(opened("/api/auth/dev?as=" + as + "&key=" + KEY, "none").body()).as(as)
                    .contains("below to sign").doesNotContain("<script>");
        }
    }

    @Test
    void theKeyIsGoodOnceAndForAWhileOnly() {
        AtomicReference<Instant> now = new AtomicReference<>(Instant.parse("2026-12-22T10:00:00Z"));
        DevSignInConfiguration.RunKey key = new DevSignInConfiguration.RunKey(KEY, now::get);

        assertThat(key.spend(KEY.substring(1))).as("a wrong key").isFalse();
        assertThat(key.spend("")).isFalse();
        assertThat(key.spend(KEY)).as("which spends nothing").isTrue();
        assertThat(key.spend(KEY)).as("once only").isFalse();

        key.issue(KEY);
        now.set(now.get().plus(DevSignInConfiguration.RunKey.LIFETIME));
        assertThat(key.spend(KEY)).as("good to the end of its lifetime").isTrue();

        key.issue(KEY);
        now.set(now.get().plus(DevSignInConfiguration.RunKey.LIFETIME).plusSeconds(1));
        assertThat(key.spend(KEY)).as("then no more").isFalse();
        now.set(now.get().minus(DevSignInConfiguration.RunKey.LIFETIME));
        assertThat(key.spend(KEY)).as("nor ever again, should the clock go back").isFalse();

        DevSignInConfiguration.RunKey none = new DevSignInConfiguration.RunKey("", now::get);
        assertThat(none.spend("")).as("without dev:local there is none").isFalse();
    }

    @Test
    void theMadeUpUsersSignInAnswersThisMachineOnly() throws Exception {
        assertThat(DevSignInConfiguration.isLoopback("127.0.0.1")).isTrue();
        assertThat(DevSignInConfiguration.isLoopback("::1")).isTrue();
        assertThat(DevSignInConfiguration.isLoopback("0:0:0:0:0:0:0:1")).isTrue();
        assertThat(DevSignInConfiguration.isLoopback("192.168.1.20")).isFalse();
        assertThat(DevSignInConfiguration.isLoopback("localhost")).as("never looked up").isFalse();
        assertThat(DevSignInConfiguration.isLoopback(null)).isFalse();

        // Each of the page's routes is answered as an unknown path is, status and headers alike (a GET with 404, a
        // POST by the app's CSRF check); the page's own filter chain, whose CSRF check reads the form, is not used.
        for (String address : new String[] {"192.168.1.20", "::ffff:192.168.1.20", "203.0.113.7"}) {
            assertRefusedAsAnUnknownPath(address, "localhost");
        }
        for (String address : new String[] {"127.0.0.1", "::1", "::ffff:127.0.0.1"}) {
            assertThat(answer(pageRequest(), address, "localhost")).as(address).isEqualTo(200);
            assertThat(answer(formRequest(), address, "localhost")).as("the CSRF check still holds").isEqualTo(403);
        }
    }

    @Test
    void aPageWhoseNameWasPointedAtThisMachine_orAForwardedRequest_isTurnedAway() throws Exception {
        assertThat(DevSignInConfiguration.namesThisMachine("localhost")).isTrue();
        assertThat(DevSignInConfiguration.namesThisMachine("LOCALHOST")).isTrue();
        assertThat(DevSignInConfiguration.namesThisMachine("127.0.0.1")).isTrue();
        assertThat(DevSignInConfiguration.namesThisMachine("[::1]")).isTrue();
        assertThat(DevSignInConfiguration.namesThisMachine("attacker.example")).isFalse();
        assertThat(DevSignInConfiguration.namesThisMachine("localhost.attacker.example")).isFalse();
        assertThat(DevSignInConfiguration.namesThisMachine("192.168.1.20")).isFalse();
        assertThat(DevSignInConfiguration.namesThisMachine(null)).isFalse();

        // DNS rebinding, and a browser on the network opening this machine's address through Angular's server.
        for (String host : new String[] {"attacker.example", "192.168.1.20"}) {
            assertRefusedAsAnUnknownPath("127.0.0.1", host);
        }
        for (String header : new String[] {"Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Real-IP"}) {
            assertThat(answer(pageRequest().header(header, "203.0.113.7"), "127.0.0.1", "localhost")).as(header)
                    .isEqualTo(404);
        }

        // The real server: from this machine by its name it answers, with a forwarding header it does not.
        assertThat(browser.get("/api/auth/dev").statusCode()).isEqualTo(200);
        HttpResponse<String> named = browser.send(browser.request("/api/auth/dev").header("X-Forwarded-For",
                "203.0.113.7").GET().build(), HttpResponse.BodyHandlers.ofString());
        assertThat(named.statusCode()).isEqualTo(404);
    }

    /**
     * A request turned away gets what a backend without the page gives: the app's own answer for an unknown path
     * under /api/auth, on the real server, its headers and its error body too (but for the path it names and when).
     */
    @Test
    void aRequestTurnedAwayCannotTellThePageIsThere() throws Exception {
        for (String method : new String[] {"GET", "POST"}) {
            for (String path : new String[] {DevSignInConfiguration.PATH, DevSignInConfiguration.PATH + "/sign-out"}) {
                HttpResponse<String> refused = forwarded(method, path);
                HttpResponse<String> unknown = forwarded(method, NO_SUCH_PATH);
                String what = method + " " + path;
                assertThat(refused.statusCode()).as(what).isEqualTo(unknown.statusCode())
                        .isEqualTo("GET".equals(method) ? 404 : 403);
                assertThat(comparable(refused.headers().map())).as(what)
                        .isEqualTo(comparable(unknown.headers().map()));
                assertThat(comparable(refused.body(), path)).as(what)
                        .isEqualTo(comparable(unknown.body(), NO_SUCH_PATH));
            }
        }
    }

    /** A path under /api/auth that nothing answers. */
    private static final String NO_SUCH_PATH = "/api/auth/no-such-page";

    /** The request as a proxy forwards it for a client on the network, by a browser with no cookies yet. */
    private HttpResponse<String> forwarded(String method, String path) throws Exception {
        HttpTestClient fresh = new HttpTestClient(port);
        return fresh.send(fresh.request(path).header("X-Forwarded-For", "203.0.113.7")
                        .header("Content-Type", "application/x-www-form-urlencoded")
                        .method(method, HttpRequest.BodyPublishers.ofString("as=superadmin")).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    /**
     * Each of the page's routes from the address for the host gets what the same request for an unknown path gets,
     * through the server's filters.
     */
    private void assertRefusedAsAnUnknownPath(String address, String host) throws Exception {
        String[][] requests = {{"GET", DevSignInConfiguration.PATH}, {"POST", DevSignInConfiguration.PATH},
                {"POST", DevSignInConfiguration.PATH + "/sign-out"}};
        for (String[] request : requests) {
            MockHttpServletResponse refused = response(
                    MockMvcRequestBuilders.request(HttpMethod.valueOf(request[0]), request[1])
                            .param("as", "superadmin"), address, host);
            MockHttpServletResponse unknown = response(
                    MockMvcRequestBuilders.request(HttpMethod.valueOf(request[0]), NO_SUCH_PATH)
                            .param("as", "superadmin"), address, host);
            String what = "%s %s from %s for %s".formatted(request[0], request[1], address, host);
            assertThat(refused.getStatus()).as(what).isEqualTo(unknown.getStatus())
                    .isEqualTo("GET".equals(request[0]) ? 404 : 403);
            assertThat(comparable(refused)).as(what).isEqualTo(comparable(unknown));
            assertThat(refused.getContentAsString()).as(what).isEqualTo(unknown.getContentAsString());
        }
    }

    /** The response's headers, each cookie by its name only (a new CSRF token each time), without the date. */
    private static Map<String, List<String>> comparable(Map<String, List<String>> headers) {
        Map<String, List<String>> kept = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        headers.forEach((name, values) -> {
            if (!name.equalsIgnoreCase("Date")) {
                kept.put(name, name.equalsIgnoreCase("Set-Cookie")
                        ? values.stream().map(cookie -> cookie.substring(0, cookie.indexOf('='))).toList()
                        : values);
            }
        });
        return kept;
    }

    private static Map<String, List<String>> comparable(MockHttpServletResponse response) {
        Map<String, List<String>> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        response.getHeaderNames().forEach(name -> headers.put(name, response.getHeaders(name)));
        return comparable(headers);
    }

    /** The error body, with the path it names and the time it gives taken out. */
    private static String comparable(String body, String path) {
        return body.replace(path, "<path>").replaceAll("\"timestamp\":\"[^\"]*\"", "\"timestamp\":\"<time>\"");
    }

    /** The page, as MockMvc asks for it. */
    private static MockHttpServletRequestBuilder pageRequest() {
        return MockMvcRequestBuilders.get(DevSignInConfiguration.PATH);
    }

    /** The superadmin's form, posted without the page's CSRF token. */
    private static MockHttpServletRequestBuilder formRequest() {
        return MockMvcRequestBuilders.post(DevSignInConfiguration.PATH).param("as", "superadmin");
    }

    /** The status of the request through the server's filters, as coming from the address for the host. */
    private int answer(MockHttpServletRequestBuilder request, String address, String host) throws Exception {
        return response(request, address, host).getStatus();
    }

    /** The response to the request through the server's filters, as coming from the address for the host. */
    private MockHttpServletResponse response(MockHttpServletRequestBuilder request, String address, String host)
            throws Exception {
        return mvc.perform(request.with(r -> {
            r.setRemoteAddr(address);
            r.setServerName(host);
            return r;
        })).andReturn().getResponse();
    }

    @Test
    void itWillNotRunWhereTheServerTakesAddressesFromForwardedHeaders() {
        assertThat(DevSignInConfiguration.addressesFromHeaders(new MockEnvironment())).isFalse();
        assertThat(DevSignInConfiguration.addressesFromHeaders(
                new MockEnvironment().withProperty("server.forward-headers-strategy", "none"))).isFalse();
        assertThat(DevSignInConfiguration.addressesFromHeaders(
                new MockEnvironment().withProperty("server.forward-headers-strategy", "native"))).isTrue();
        assertThat(DevSignInConfiguration.addressesFromHeaders(
                new MockEnvironment().withProperty("server.forward-headers-strategy", "FRAMEWORK"))).isTrue();
        assertThat(DevSignInConfiguration.addressesFromHeaders(
                new MockEnvironment().withProperty("spring.main.cloud-platform", "kubernetes"))).isTrue();
        assertThat(DevSignInConfiguration.addressesFromHeaders(new MockEnvironment()
                .withProperty("spring.main.cloud-platform", "kubernetes")
                .withProperty("server.forward-headers-strategy", "none"))).isFalse();
        for (String strategy : new String[] {"web-server", "web_server", "framework", "native"}) {
            assertThat(DevSignInConfiguration.addressesFromHeaders(new MockEnvironment()
                    .withProperty("server.request.header.forwarded.strategy", strategy))).as(strategy).isTrue();
        }
        assertThat(DevSignInConfiguration.addressesFromHeaders(new MockEnvironment()
                .withProperty("server.request.header.forwarded.strategy", "none"))).isFalse();
        assertThat(DevSignInConfiguration.addressesFromHeaders(new MockEnvironment()
                .withProperty("server.tomcat.remoteip.remote-ip-header", "X-Forwarded-For"))).isTrue();
        assertThat(DevSignInConfiguration.addressesFromHeaders(new MockEnvironment()
                .withProperty("server.tomcat.remoteip.protocol-header", "X-Forwarded-Proto"))).isTrue();
        assertThat(DevSignInConfiguration.addressesFromHeaders(new MockEnvironment()
                .withProperty("server.request.header.forwarded.strategy", "none")
                .withProperty("server.tomcat.remoteip.remote-ip-header", "X-Forwarded-For")))
                .as("Tomcat's header adds the valve whatever the strategy").isTrue();

        // As an environment variable, read as Spring Boot reads it.
        StandardEnvironment variables = new StandardEnvironment();
        variables.getPropertySources().replace(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME,
                new SystemEnvironmentPropertySource(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME,
                        Map.of("SERVER_REQUEST_HEADER_FORWARDED_STRATEGY", "web-server")));
        ConfigurationPropertySources.attach(variables);
        assertThat(DevSignInConfiguration.addressesFromHeaders(variables)).isTrue();

        assertThatThrownBy(() -> new DevSignInConfiguration().devSignInSecurity(null,
                new MockEnvironment().withProperty("server.forward-headers-strategy", "native")))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("forwarded-header strategy");
    }

    @Test
    void theKeyComesFromTheEnvironmentVariableDevLocalSets() {
        // frontend/scripts/dev-backends.mjs: SIGN_IN_KEY_VARIABLE
        StandardEnvironment environment = new StandardEnvironment();
        // In place of the real environment variables: Spring reads relaxed names only from the source of that name.
        environment.getPropertySources().replace(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME,
                new SystemEnvironmentPropertySource(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME,
                        Map.of("RRPG_DEV_SIGNINKEY", "from-dev-local")));
        ConfigurationPropertySources.attach(environment);

        assertThat(environment.resolvePlaceholders("${rrpg.dev.sign-in-key:}")).isEqualTo("from-dev-local");
    }

    /** The page as a browser opens it: Sec-Fetch-Site says where from ({@code none}: typed, or opened by a program). */
    private HttpResponse<String> opened(String path, @Nullable String site) throws Exception {
        HttpRequest.Builder request = browser.request(path).GET();
        if (site != null) {
            request.header("Sec-Fetch-Site", site);
        }
        return browser.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> signIn(String persona) throws Exception {
        return signIn(browser, persona);
    }

    private HttpResponse<String> signIn(HttpTestClient on, String persona) throws Exception {
        return post(on, "/api/auth/dev", "as=" + URLEncoder.encode(persona, StandardCharsets.UTF_8));
    }

    private HttpResponse<String> post(String path, String form) throws Exception {
        return post(browser, path, form);
    }

    /** Posts the form with the CSRF token of a fresh page, as the browser does. */
    private HttpResponse<String> post(HttpTestClient on, String path, String form) throws Exception {
        Matcher csrf = CSRF.matcher(page(on));
        assertThat(csrf.find()).isTrue();
        String body = (form.isEmpty() ? "" : form + "&") + "_csrf=" + URLEncoder.encode(csrf.group(1),
                StandardCharsets.UTF_8);
        return on.send(on.request(path)
                        .header("Content-Type", "application/x-www-form-urlencoded")
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private String page() throws Exception {
        return page(browser);
    }

    private String page(HttpTestClient on) throws Exception {
        HttpResponse<String> response = on.get("/api/auth/dev");
        assertThat(response.statusCode()).isEqualTo(200);
        return response.body();
    }

    /** The sign-in status, which answers everybody. */
    private JsonNode status() throws Exception {
        return status(browser);
    }

    private JsonNode status(HttpTestClient on) throws Exception {
        HttpResponse<String> response = on.get("/api/auth/status");
        assertThat(response.statusCode()).isEqualTo(200);
        return HttpTestClient.json(response);
    }
}
