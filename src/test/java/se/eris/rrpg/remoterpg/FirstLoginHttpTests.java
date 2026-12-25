package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.session.Session;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.session.FindByIndexNameSessionRepository;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.web.RequestsUnderWay;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.OutputStream;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/**
 * A browser's first campaign login moves it to a new session ({@link SessionLogin#newSessionOnFirstLogin}), as a
 * sign-in does, and what the new session takes over. Over HTTP, on the server's own port, with a browser's requests in
 * several orders: one is held by its body (as BodyArrivedCheckHttpTests does).
 */
@SignInRequiredTest
class FirstLoginHttpTests {

    /** What the attribute of each campaign login is named, before the participant's id (SessionLogin.PREFIX). */
    private static final String LOGIN_PREFIX = SessionLogin.class.getName() + ".login.";
    private static final String JOIN = "/api/sessions/join";
    private static final String SIGN_IN = "/api/auth/telegram";

    @LocalServerPort
    int port;
    @Autowired
    FindByIndexNameSessionRepository<? extends Session> sessions;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    RequestsUnderWay underWay;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;

    private final ObjectMapper json = new ObjectMapper();

    /** Whether the database has a session of the id, whatever is kept in memory. */
    private boolean stored(String sessionId) {
        Integer rows = jdbc.queryForObject("select count(*) from spring_session where session_id = ?",
                Integer.class, sessionId);
        return rows != null && rows == 1;
    }

    private static long uniqueId() {
        return TelegramIds.next();
    }

    /** Starts a sign-in with Telegram on the browser, which gives it a session without a login; its nonce. */
    private String startSignIn(HttpTestClient on) throws Exception {
        HttpResponse<String> started = on.post("/api/auth/telegram/start", "{}");
        assertThat(started.statusCode()).isEqualTo(200);
        return json.readTree(started.body()).get("nonce").asString();
    }

    /** Completes the sign-in with Telegram that was started with the nonce on the browser; the answer's status. */
    private int completeSignIn(HttpTestClient on, String nonce, long telegramId, String name) throws Exception {
        return on.post(SIGN_IN, signInBody(nonce, telegramId, name)).statusCode();
    }

    private String signInBody(String nonce, long telegramId, String name) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("nonce", nonce);
        body.put("result", signedByTelegram("123456:test-secret", Instant.now(), telegramId, name));
        return json.writeValueAsString(body);
    }

    /** The user of the Telegram account. */
    private AppUser userOf(long telegramId) {
        return identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(telegramId))
                .flatMap(identity -> repository.findById(identity.getUserId())).orElseThrow();
    }

    /** Joins the campaign on the browser; what its login is named in the session. */
    private static String join(HttpTestClient on, String joinCode) throws Exception {
        HttpResponse<String> joined = on.post(JOIN, "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Vic\"}");
        assertThat(joined.statusCode()).isEqualTo(200);
        return LOGIN_PREFIX + HttpTestClient.json(joined).get("participantId").asString();
    }

    /** A campaign of an approved user's, to join: its join code. */
    private String campaignToJoin(String name) throws Exception {
        HttpTestClient host = new HttpTestClient(port);
        long telegramId = uniqueId();
        assertThat(completeSignIn(host, startSignIn(host), telegramId, "Hanna")).isEqualTo(200);
        AppUser user = userOf(telegramId);
        user.setStatus(UserStatus.APPROVED);
        repository.save(user);
        HttpResponse<String> created = host.post("/api/sessions", "{\"sessionName\":\"" + name + "\"}");
        assertThat(created.statusCode()).isEqualTo(200);
        return HttpTestClient.json(created).get("joinCode").asString();
    }

    /** The id of the browser's HTTP session, from its cookie (Spring Session keeps it there in Base64). */
    private static String sessionIdOf(HttpTestClient browser) {
        return new String(Base64.getDecoder().decode(browser.cookie("SESSION")), StandardCharsets.UTF_8);
    }

    private static String cookieOf(String sessionId) {
        return Base64.getEncoder().encodeToString(sessionId.getBytes(StandardCharsets.UTF_8));
    }

    /** The names of the campaign logins the session of the id holds; null when the id finds none. */
    private List<String> loginsUnder(String sessionId) {
        Session session = sessions.findById(sessionId);
        return session == null ? null
                : session.getAttributeNames().stream().filter(name -> name.startsWith(LOGIN_PREFIX)).sorted().toList();
    }

    /**
     * Starts a request with the session of the id. All of the body but its last byte is sent, and the server has read
     * that when this returns: the filters have let the request in (and read the session on the way,
     * CampaignLoginFilter), and it waits for the rest.
     */
    private Socket held(String path, String sessionId, byte[] body) throws Exception {
        String xsrf = UUID.randomUUID().toString();
        Socket socket = new Socket("localhost", port);
        socket.setSoTimeout(30_000);
        String head = "POST " + path + " HTTP/1.1\r\n"
                + "Host: localhost:" + port + "\r\n"
                + "Cookie: SESSION=" + cookieOf(sessionId) + "; XSRF-TOKEN=" + xsrf + "\r\n"
                + "X-XSRF-TOKEN: " + xsrf + "\r\n"
                + "Content-Type: application/json\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Connection: close\r\n\r\n";
        OutputStream out = socket.getOutputStream();
        out.write(head.getBytes(StandardCharsets.US_ASCII));
        out.write(body, 0, body.length - 1);
        out.flush();
        underWay.awaitRead(path, body.length - 1, 1);
        return socket;
    }

    /** The answer of a held request: its status, and the browser's session it names (null for none). */
    private record Answer(int status, String sessionId) {
    }

    /** Sends the last byte of the held request's body; its answer, once it has ended. */
    private static Answer finish(Socket socket, byte[] body) throws Exception {
        try (socket) {
            OutputStream out = socket.getOutputStream();
            out.write(body, body.length - 1, 1);
            out.flush();
            String response = new String(socket.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            int status = Integer.parseInt(response.substring("HTTP/1.1 ".length(), "HTTP/1.1 ".length() + 3));
            Matcher cookie = Pattern.compile("(?im)^Set-Cookie: SESSION=([^;\\s]+)").matcher(response);
            return new Answer(status, cookie.find()
                    ? new String(Base64.getDecoder().decode(cookie.group(1)), StandardCharsets.UTF_8) : null);
        }
    }

    /** Gets the path with the session id as the only cookie. */
    private HttpResponse<String> getWithOnly(String sessionId, String path) throws Exception {
        try (HttpClient http = HttpClient.newHttpClient()) {
            return http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                    .header("Cookie", "SESSION=" + cookieOf(sessionId)).build(), HttpResponse.BodyHandlers.ofString());
        }
    }

    /** Joins the campaign as a guest with a session cookie for each id, in that order; the answer. */
    private HttpResponse<String> joinNaming(String joinCode, String... sessionIds) throws Exception {
        String xsrf = UUID.randomUUID().toString();
        StringBuilder cookies = new StringBuilder();
        for (String id : sessionIds) {
            cookies.append("SESSION=").append(cookieOf(id)).append("; ");
        }
        try (HttpClient http = HttpClient.newHttpClient()) {
            return http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + JOIN))
                    .header("Cookie", cookies + "XSRF-TOKEN=" + xsrf)
                    .header("X-XSRF-TOKEN", xsrf)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(
                            "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Vic\"}"))
                    .build(), HttpResponse.BodyHandlers.ofString());
        }
    }

    /** The id of the session the answer's cookie names. */
    private static String sessionIdIn(HttpResponse<String> response) {
        String cookie = response.headers().allValues("Set-Cookie").stream()
                .filter(value -> value.startsWith("SESSION=")).findFirst().orElseThrow();
        String value = cookie.substring("SESSION=".length(), cookie.indexOf(';'));
        return new String(Base64.getDecoder().decode(value), StandardCharsets.UTF_8);
    }

    /**
     * A request that names two sessions, each without a login (a sign-in was started on each), in either order: the
     * first campaign login moves the browser to a new session, which alone holds the login.
     */
    @ParameterizedTest
    @ValueSource(strings = {"the browser's own first", "the other first"})
    void aFirstCampaignLoginThatNamesTwoSessions_movesTheBrowserToANewOne(String order) throws Exception {
        String joinCode = campaignToJoin("Two sessions, " + order);
        HttpTestClient browser = new HttpTestClient(port);
        startSignIn(browser);
        String own = sessionIdOf(browser);
        HttpTestClient another = new HttpTestClient(port);
        startSignIn(another);
        String other = sessionIdOf(another);
        boolean ownFirst = order.equals("the browser's own first");

        HttpResponse<String> joined = ownFirst ? joinNaming(joinCode, own, other) : joinNaming(joinCode, other, own);

        assertThat(joined.statusCode()).isEqualTo(200);
        String participant = HttpTestClient.json(joined).get("participantId").asString();
        String after = sessionIdIn(joined);
        assertThat(after).as("the browser's session after the first login").isNotIn(own, other);
        assertThat(loginsUnder(after)).as("the browser's session").containsExactly(LOGIN_PREFIX + participant);
        assertThat(loginsUnder(ownFirst ? own : other)).as("the first session the request named").isNull();
        assertThat(loginsUnder(ownFirst ? other : own)).as("the session the request named after it").isEmpty();
        assertThat(getWithOnly(own, "/api/me/logins").body()).isEqualTo("[]");
        assertThat(getWithOnly(other, "/api/me/logins").body()).isEqualTo("[]");
    }

    /**
     * A browser that has a session without a login (a sign-in was started on it) joins a campaign as a guest, its
     * first campaign login, with another request of its own at the same time.
     */
    @Test
    void theFirstCampaignLoginLeavesTheBrowserLoggedIn_andTheSessionBeforeEnded() throws Exception {
        String joinCode = campaignToJoin("First login");
        HttpTestClient browser = new HttpTestClient(port);
        startSignIn(browser);
        String before = sessionIdOf(browser);
        assertThat(loginsUnder(before)).as("the session before the login: there, without a login").isEmpty();
        byte[] wrongCode = "{\"joinCode\":\"NOSUCHCODE\",\"displayName\":\"Another tab\"}"
                .getBytes(StandardCharsets.UTF_8);
        Socket held = held(JOIN, before, wrongCode);
        HttpResponse<String> joined = browser.post(JOIN,
                "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Vic\"}");
        assertThat(joined.statusCode()).isEqualTo(200);
        String participant = HttpTestClient.json(joined).get("participantId").asString();
        String after = sessionIdOf(browser);
        assertThat(after).as("the browser's session after the first login").isNotEqualTo(before);

        finish(held, wrongCode);

        assertThat(stored(before)).as("the session before, in the database").isFalse();
        assertThat(stored(after)).as("the browser's session, in the database").isTrue();
        assertThat(loginsUnder(before)).as("the session before").isNull();
        assertThat(loginsUnder(after)).as("the browser's session").containsExactly(LOGIN_PREFIX + participant);
        assertThat(getWithOnly(before, "/api/me").statusCode()).as("a request of the session before").isEqualTo(401);
        assertThat(getWithOnly(before, "/api/me/logins").body()).isEqualTo("[]");
        HttpResponse<String> me = browser.get("/api/me");
        assertThat(me.statusCode()).as("the browser itself").isEqualTo(200);
        assertThat(HttpTestClient.json(me).get("participantId").asString()).isEqualTo(participant);
        JsonNode logins = HttpTestClient.json(browser.get("/api/me/logins"));
        assertThat(logins).hasSize(1);
    }

    @Test
    void aNewSessionTakesOverWhatTheOneBeforeHolds() throws Exception {
        String joinCode = campaignToJoin("Signed out");
        HttpTestClient browser = new HttpTestClient(port);
        assertThat(completeSignIn(browser, startSignIn(browser), uniqueId(), "Vic")).isEqualTo(200);
        String login = join(browser, joinCode);
        long next = uniqueId();
        byte[] signIn = signInBody(startSignIn(browser), next, "Next").getBytes(StandardCharsets.UTF_8);
        String before = sessionIdOf(browser);
        assertThat(loginsUnder(before)).containsExactly(login);
        Socket held = held(SIGN_IN, before, signIn);
        assertThat(browser.post("/api/auth/sign-out", "{}").statusCode()).isEqualTo(200);

        Answer signedIn = finish(held, signIn);

        assertThat(signedIn.status()).isEqualTo(200);
        assertThat(signedIn.sessionId()).isNotNull().isNotEqualTo(before);
        assertThat(loginsUnder(signedIn.sessionId())).as("the campaign logins of the new session").isEmpty();
        assertThat(sessions.findById(signedIn.sessionId()).getAttributeNames()).as("only the sign-in itself")
                .containsExactlyInAnyOrder("SPRING_SECURITY_CONTEXT", UserAccess.class.getName() + ".signInKept");
        assertThat(getWithOnly(signedIn.sessionId(), "/api/auth/status").body())
                .contains("\"userId\":\"" + userOf(next).getId() + "\"");
        assertThat(stored(before)).as("the session before, in the database").isFalse();
    }

    @Test
    void aNewSessionTakesOverTheLoginsThatAreLeft() throws Exception {
        String joinCode = campaignToJoin("Stays logged in");
        String leftCode = campaignToJoin("Logged out");
        HttpTestClient browser = new HttpTestClient(port);
        String stays = join(browser, joinCode);
        String left = join(browser, leftCode);
        byte[] signIn = signInBody(startSignIn(browser), uniqueId(), "Vic").getBytes(StandardCharsets.UTF_8);
        String before = sessionIdOf(browser);
        assertThat(loginsUnder(before)).containsExactlyInAnyOrder(stays, left);
        Socket held = held(SIGN_IN, before, signIn);
        // Without a campaign named, the latest login is logged out
        assertThat(browser.post("/api/logout", "{}").statusCode()).isEqualTo(200);

        Answer signedIn = finish(held, signIn);

        assertThat(signedIn.status()).isEqualTo(200);
        assertThat(loginsUnder(signedIn.sessionId())).containsExactly(stays);
    }

    @Test
    void aWayToSignInIsAddedForWhoIsSignedIn() throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        long first = uniqueId();
        assertThat(completeSignIn(browser, startSignIn(browser), first, "Vic")).isEqualTo(200);
        assertThat(browser.post("/api/auth/link", "{}").statusCode()).isEqualTo(200);
        long next = uniqueId();
        byte[] signIn = signInBody(startSignIn(browser), next, "Next").getBytes(StandardCharsets.UTF_8);
        Socket held = held(SIGN_IN, sessionIdOf(browser), signIn);
        assertThat(browser.post("/api/auth/sign-out", "{}").statusCode()).isEqualTo(200);

        assertThat(finish(held, signIn).status()).isEqualTo(200);

        assertThat(userOf(next).getId()).isNotEqualTo(userOf(first).getId());
    }
}
