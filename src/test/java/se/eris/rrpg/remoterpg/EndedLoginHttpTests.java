package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.BrowserLogins;
import se.eris.rrpg.remoterpg.security.SignInSessions;
import se.eris.rrpg.remoterpg.web.RequestsUnderWay;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/**
 * A campaign login that ends on a browser takes every board connection opened with it there along, also one that opens
 * at that moment, and none of another browser's.
 */
@Tag(TestTags.SLOW)
@SignInRequiredTest
class EndedLoginHttpTests {

    private static final String JOIN = "/api/sessions/join";
    private static final int KEPT = 20;
    private static final Duration LONG = Duration.ofSeconds(10);

    /** How a login ends. */
    enum End {
        LOGOUT, OLDEST, SIGN_OUT, SIGN_IN
    }

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    RequestsUnderWay underWay;
    @Autowired
    BrowserLogins browserLogins;
    @Autowired
    SignInSessions signInSessions;
    @Autowired
    FindByIndexNameSessionRepository<? extends Session> sessions;

    private final ObjectMapper json = new ObjectMapper();

    private void signIn(HttpTestClient browser, long id) throws Exception {
        String nonce = json.readTree(browser.post("/api/auth/telegram/start", "{}").body()).get("nonce").asString();
        assertThat(browser.post("/api/auth/telegram", json.writeValueAsString(Map.of("nonce", nonce, "result",
                signedByTelegram("123456:test-secret", Instant.now(), id, "Hanna")))).statusCode()).isEqualTo(200);
    }

    /** The invitation code of a new campaign. */
    private String campaign() throws Exception {
        HttpTestClient host = new HttpTestClient(port);
        long id = UniqueIds.next();
        signIn(host, id);
        AppUser user = identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(id))
                .flatMap(identity -> users.findById(identity.getUserId())).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        users.save(user);
        HttpResponse<String> made = host.post("/api/sessions", "{\"sessionName\":\"Ended logins\"}");
        assertThat(made.statusCode()).isEqualTo(200);
        return HttpTestClient.json(made).get("joinCode").asString();
    }

    private String joining(String code, String key) {
        Map<String, String> body = new HashMap<>(Map.of("joinCode", code, "displayName", "Pat"));
        if (key != null) {
            body.put("rejoinKey", key);
        }
        return json.writeValueAsString(body);
    }

    private JsonNode join(HttpTestClient browser, String code, String key) throws Exception {
        HttpResponse<String> joined = browser.post(JOIN, joining(code, key));
        assertThat(joined.statusCode()).as(joined.body()).isEqualTo(200);
        return HttpTestClient.json(joined);
    }

    private static String participantOf(JsonNode place) {
        return place.get("participantId").asString();
    }

    private static String rejoinKey(HttpTestClient browser, JsonNode place) throws Exception {
        browser.participant(participantOf(place));
        HttpResponse<String> key = browser.post("/api/sessions/" + place.get("sessionId").asString()
                + "/participants/" + participantOf(place) + "/rejoin-key", "{}");
        browser.participant(null);
        return HttpTestClient.json(key).get("rejoinKey").asString();
    }

    private StompSession connect(HttpTestClient browser, String participant) throws Exception {
        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        headers.add("Cookie", browser.cookieHeader());
        return new WebSocketStompClient(new StandardWebSocketClient())
                .connectAsync("ws://localhost:" + port + "/ws?participant=" + participant, headers,
                        new StompHeaders(), new StompSessionHandlerAdapter() {
                        }).get(30, TimeUnit.SECONDS);
    }

    private static boolean closedWithin(StompSession socket, Duration time) throws InterruptedException {
        long start = System.nanoTime();
        while (socket.isConnected() && System.nanoTime() - start < time.toNanos()) {
            Thread.sleep(10);
        }
        return !socket.isConnected();
    }

    /** Ends the browser's login of the participant, its oldest. */
    private void end(HttpTestClient browser, String participant, String code, End how) throws Exception {
        switch (how) {
            case LOGOUT -> {
                browser.participant(participant);
                assertThat(browser.post("/api/logout", "{}").statusCode()).isEqualTo(200);
                browser.participant(null);
            }
            case OLDEST -> join(browser, code, null);
            case SIGN_OUT -> assertThat(browser.post("/api/auth/sign-out", "{}").statusCode()).isEqualTo(200);
            case SIGN_IN -> signIn(browser, UniqueIds.next());
        }
    }

    /**
     * A client that connects again the moment its connection is closed, with the cookies it had, is refused or closed
     * too. Several rounds: closed before the session was saved, most of them would stay.
     */
    @ParameterizedTest
    @EnumSource
    void aConnectionOpenedAsTheLoginEndsDoesNotStay(End how) throws Exception {
        for (int round = 0; round < 6; round++) {
            String code = campaign(); // one of its own: a campaign holds a hundred participants
            HttpTestClient browser = new HttpTestClient(port);
            String place = participantOf(join(browser, code, null));
            for (int login = 1; how == End.OLDEST && login < KEPT; login++) {
                join(browser, code, null);
            }
            String cookies = browser.cookieHeader();
            StompSession board = connect(browser, place);
            CompletableFuture<StompSession> again = new CompletableFuture<>();
            Thread.ofVirtual().start(() -> {
                try {
                    while (board.isConnected()) {
                        Thread.onSpinWait();
                    }
                    WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
                    headers.add("Cookie", cookies);
                    again.complete(new WebSocketStompClient(new StandardWebSocketClient())
                            .connectAsync("ws://localhost:" + port + "/ws?participant=" + place, headers,
                                    new StompHeaders(), new StompSessionHandlerAdapter() {
                                    }).get(10, TimeUnit.SECONDS));
                } catch (Exception refused) {
                    again.complete(null);
                }
            });

            end(browser, place, code, how);

            assertThat(closedWithin(board, LONG)).as("the board, round " + round).isTrue();
            StompSession late = again.get(20, TimeUnit.SECONDS);
            assertThat(late == null || closedWithin(late, Duration.ofSeconds(2)))
                    .as("the one opened as it closed, round " + round).isTrue();
        }
    }

    /**
     * A request held back by its body has the session as it was when it began: a guest's login, dead since the
     * browser's user took the place over. It ends the place's new login all the same, whose board closes with it.
     */
    @Test
    void theBoardOfANewerLoginThatAHeldRequestEndsClosesToo() throws Exception {
        String code = campaign();
        HttpTestClient browser = new HttpTestClient(port);
        JsonNode place = join(browser, code, null);
        String key = rejoinKey(browser, place);
        for (int login = 1; login < KEPT; login++) {
            join(browser, code, null);
        }
        signIn(browser, UniqueIds.next());
        try (HeldJoin held = new HeldJoin(browser.cookie("SESSION"), campaign(), 1)) {
            assertThat(participantOf(join(browser, code, key))).as("taken over").isEqualTo(participantOf(place));
            StompSession board = connect(browser, participantOf(place));

            held.finish();

            assertThat(closedWithin(board, LONG)).as("the board of the login that ended").isTrue();
        }
    }

    /** A request whose body's last byte is held back: it has the browser's session as it was when it began. */
    private class Held implements AutoCloseable {

        private final Socket socket;
        private final byte[] body;

        /** @param held how many requests of the path are held back then, this one too */
        Held(String method, String path, String session, String participant, String sent, int held) throws Exception {
            socket = new Socket("localhost", port);
            body = sent.getBytes(StandardCharsets.UTF_8);
            socket.setSoTimeout(30_000);
            String xsrf = UUID.randomUUID().toString();
            OutputStream out = socket.getOutputStream();
            out.write((method + " " + path + " HTTP/1.1\r\nHost: localhost:" + port + "\r\nCookie: SESSION=" + session
                    + "; XSRF-TOKEN=" + xsrf + "\r\nX-XSRF-TOKEN: " + xsrf
                    + (participant == null ? "" : "\r\nX-Participant-Id: " + participant)
                    + "\r\nContent-Type: application/json\r\nContent-Length: " + body.length
                    + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            out.write(body, 0, body.length - 1);
            out.flush();
            underWay.awaitRead(path, body.length - 1, held);
        }

        /** Sends the rest; the whole answer. */
        String answer() throws Exception {
            socket.getOutputStream().write(body, body.length - 1, 1);
            socket.getOutputStream().flush();
            return new String(socket.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        }

        @Override
        public void close() throws IOException {
            socket.close();
        }
    }

    /**
     * A join held back. It names a login the browser lacks, so that it is let in with none: one let in with a login is
     * refused once that is logged out.
     */
    private final class HeldJoin extends Held {

        HeldJoin(String session, String code, int held) throws Exception {
            super("POST", JOIN, session, UUID.randomUUID().toString(), joining(code, null), held);
        }

        /** Sends the rest; the participant joined as. */
        String finish() throws Exception {
            String answer = answer();
            assertThat(answer).startsWith("HTTP/1.1 200");
            return participantOf(json.readTree(answer.substring(answer.indexOf('{'), answer.lastIndexOf('}') + 1)));
        }
    }

    /** A join that began before somebody signed in on the browser would take it away from their session. */
    @Test
    void aJoinOvertakenByASignInIsRefused_andTheBrowserStaysSignedIn() throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        assertThat(browser.post("/api/auth/telegram/start", "{}").statusCode()).isEqualTo(200);
        try (HeldJoin held = new HeldJoin(browser.cookie("SESSION"), campaign(), 1)) {
            signIn(browser, UniqueIds.next());

            assertThat(held.answer()).startsWith("HTTP/1.1 409").doesNotContain("Set-Cookie: SESSION=");
        }
    }

    /** A guest's request held back since before they logged out makes them no way back in, moved meanwhile or not. */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void aRequestHeldBackSinceBeforeTheLogoutIsRefused(boolean moved) throws Exception {
        String code = campaign();
        HttpTestClient browser = new HttpTestClient(port);
        JsonNode place = join(browser, code, null);
        String participant = participantOf(place);
        try (Held held = new Held("POST", "/api/sessions/" + place.get("sessionId").asString() + "/participants/"
                + participant + "/rejoin-key", browser.cookie("SESSION"), participant, "{}  ", 1)) {
            if (moved) {
                signIn(browser, UniqueIds.next());
            }
            end(browser, participant, code, End.LOGOUT);

            assertThat(held.answer()).startsWith("HTTP/1.1 401").doesNotContain("rejoinKey");
        }
    }

    /**
     * A join sent with the old cookie just after the sign-in, before the browser had its answer: it would get a session
     * of its own, whose cookie takes the browser away from the one signed in.
     */
    @Test
    void aJoinWithTheCookieFromJustBeforeASignInIsRefused() throws Exception {
        String code = campaign();
        HttpTestClient browser = new HttpTestClient(port);
        assertThat(browser.post("/api/auth/telegram/start", "{}").statusCode()).isEqualTo(200);
        String before = browser.cookie("SESSION");
        signIn(browser, UniqueIds.next());

        try (HeldJoin late = new HeldJoin(before, code, 1)) {
            assertThat(late.answer()).startsWith("HTTP/1.1 409").doesNotContain("Set-Cookie: SESSION=");
        }
    }

    /** A home page's row names its place in the path: logged out of that one, though let in with another login. */
    @Test
    void aHomePageRowsRequestHeldBackSinceBeforeItsLogoutIsRefused() throws Exception {
        String code = campaign();
        HttpTestClient browser = new HttpTestClient(port);
        String first = participantOf(join(browser, code, null));
        join(browser, code, null); // the latest, which a request that names none is let in with
        try (Held held = new Held("PUT", "/api/me/logins/" + first + "/campaign/name", browser.cookie("SESSION"), null,
                "{\"name\":\"Late\"}", 1)) {
            end(browser, first, code, End.LOGOUT);

            assertThat(held.answer()).startsWith("HTTP/1.1 401");
        }
    }

    /** The same request while the browser stays logged in: a sign-in that moves it does not end it. */
    @Test
    void aRequestHeldBackAsTheBrowserIsMovedIsCarriedOut() throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        JsonNode place = join(browser, campaign(), null);
        String participant = participantOf(place);
        try (Held held = new Held("POST", "/api/sessions/" + place.get("sessionId").asString() + "/participants/"
                + participant + "/rejoin-key", browser.cookie("SESSION"), participant, "{}  ", 1)) {
            signIn(browser, UniqueIds.next());

            assertThat(held.answer()).startsWith("HTTP/1.1 200").contains("rejoinKey");
        }
    }

    /** Signing in once more moves the browser: signing out then reaches the requests from before that too. */
    @Test
    void aRequestHeldBackSinceBeforeASecondSignInIsRefusedAfterTheSignOut() throws Exception {
        long id = UniqueIds.next();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, id);
        try (Held held = new Held("PUT", "/api/me/display-name", browser.cookie("SESSION"), null,
                "{\"displayName\":\"Late %d\"}".formatted(id), 1)) {
            signIn(browser, id);
            end(browser, null, null, End.SIGN_OUT);

            assertThat(held.answer()).startsWith("HTTP/1.1 401");
        }
    }

    /** A session ran out under an open board: the next person to join on the browser closes it as they come. */
    @Test
    void theBoardOfASessionThatIsGoneClosesAsTheNextPersonJoins() throws Exception {
        String code = campaign();
        HttpTestClient browser = new HttpTestClient(port);
        StompSession board = connect(browser, participantOf(join(browser, code, null)));
        sessions.deleteById(new String(Base64.getDecoder().decode(browser.cookie("SESSION")),
                StandardCharsets.UTF_8));

        join(browser, code, null);

        assertThat(closedWithin(board, LONG)).isTrue();
    }

    /**
     * A first login moves the browser from a session its request read without a login. One that another request made
     * there since ends with that session, and its board closes.
     */
    @Test
    void theBoardOfALoginThatAFirstLoginsMoveEndsCloses() throws Exception {
        String code = campaign();
        HttpTestClient browser = new HttpTestClient(port);
        JsonNode first = join(browser, code, null);
        String session = browser.cookie("SESSION");
        try (HeldJoin withALogin = new HeldJoin(session, code, 1)) {
            end(browser, participantOf(first), code, End.LOGOUT);
            try (HeldJoin withoutOne = new HeldJoin(session, code, 2)) {
                StompSession board = connect(browser, withALogin.finish());

                withoutOne.finish();

                assertThat(closedWithin(board, LONG)).isTrue();
            }
        }
    }

    /**
     * A logout or a sign-out that comes with the cookie from before a sign-in on the browser, as one sent at the same
     * moment does: the sign-in took the login along, so it is refused, and the browser's new cookie stays.
     */
    @ParameterizedTest
    @ValueSource(strings = {"/api/logout", "/api/auth/sign-out"})
    void leavingWithTheCookieFromBeforeASignInIsRefused(String path) throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        String place = participantOf(join(browser, campaign(), null));
        String before = browser.cookie("SESSION");
        signIn(browser, UniqueIds.next());

        String xsrf = UUID.randomUUID().toString();
        try (HttpClient http = HttpClient.newHttpClient()) {
            HttpResponse<String> answer = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                    .header("Cookie", "SESSION=" + before + "; XSRF-TOKEN=" + xsrf).header("X-XSRF-TOKEN", xsrf)
                    .header("X-Participant-Id", place).POST(HttpRequest.BodyPublishers.noBody()).build(),
                    HttpResponse.BodyHandlers.ofString());

            assertThat(answer.statusCode()).as(answer.body()).isEqualTo(409);
            assertThat(answer.headers().allValues("Set-Cookie")).noneMatch(cookie -> cookie.startsWith("SESSION="));
        }
        connect(browser, place).disconnect(); // logged in still, as told
    }

    /** A session may run out while a board opened with it stays: leaving the browser closes that one too. */
    @ParameterizedTest
    @EnumSource(names = {"LOGOUT", "SIGN_OUT"})
    void theBoardOfASessionThatIsGoneClosesAsTheBrowserIsLeft(End how) throws Exception {
        String code = campaign();
        HttpTestClient browser = new HttpTestClient(port);
        String place = participantOf(join(browser, code, null));
        StompSession board = connect(browser, place);
        sessions.deleteById(new String(Base64.getDecoder().decode(browser.cookie("SESSION")),
                StandardCharsets.UTF_8));

        end(browser, place, code, how);

        assertThat(closedWithin(board, LONG)).isTrue();
    }

    /** The same place's login on another browser is another login: its board stays open, however the first one ends. */
    @ParameterizedTest
    @EnumSource
    void anotherBrowsersBoardOfThePlaceStaysOpen(End how) throws Exception {
        String code = campaign();
        HttpTestClient browser = new HttpTestClient(port);
        JsonNode place = join(browser, code, null);
        HttpTestClient another = new HttpTestClient(port);
        assertThat(participantOf(join(another, code, rejoinKey(browser, place)))).isEqualTo(participantOf(place));
        for (int login = 1; how == End.OLDEST && login < KEPT; login++) {
            join(browser, code, null);
        }
        StompSession here = connect(browser, participantOf(place));
        StompSession there = connect(another, participantOf(place));

        end(browser, participantOf(place), code, how);

        assertThat(closedWithin(here, LONG)).as("this browser's").isTrue();
        assertThat(there.isConnected()).as("the other browser's").isTrue();
        there.disconnect();
    }

    /**
     * A user blocked or deleted, or one of their ways to sign in removed, is signed out on every browser signed in with
     * it: the boards that browser had open close, a guest's place's too. One of a place it was logged in to that is
     * somebody else's by now stays open for them.
     */
    @Test
    void endingAUsersSessionsClosesTheirBrowsersBoards_andNobodyElses() throws Exception {
        String code = campaign();
        HttpTestClient browser = new HttpTestClient(port);
        JsonNode theirs = join(browser, code, null);
        JsonNode lost = join(browser, code, null);
        HttpTestClient holder = new HttpTestClient(port);
        signIn(holder, UniqueIds.next());
        join(holder, code, rejoinKey(browser, lost));
        long id = UniqueIds.next();
        signIn(browser, id);
        StompSession board = connect(browser, participantOf(theirs));
        StompSession others = connect(holder, participantOf(lost));

        signInSessions.endAll(List.of(identities.findByProviderAndSubject(SignInProvider.TELEGRAM,
                String.valueOf(id)).orElseThrow()));

        assertThat(closedWithin(board, LONG)).as("the guest's place on their browser").isTrue();
        assertThat(others.isConnected()).as("the place somebody else took over").isTrue();
        others.disconnect();
    }

    /** What a connection is checked against as it opens: the browser's session as it is saved then. */
    @Test
    void aBrowserHoldsItsLoginsUntilTheyEnd() throws Exception {
        String code = campaign();
        HttpTestClient browser = new HttpTestClient(port);
        UUID left = UUID.fromString(participantOf(join(browser, code, null)));
        UUID kept = UUID.fromString(participantOf(join(browser, code, null)));
        String session = new String(Base64.getDecoder().decode(browser.cookie("SESSION")), StandardCharsets.UTF_8);
        assertThat(browserLogins.holds(session, left)).isTrue();

        end(browser, left.toString(), code, End.LOGOUT);
        assertThat(browserLogins.holds(session, left)).as("logged out").isFalse();
        assertThat(browserLogins.holds(session, kept)).as("the other login").isTrue();

        end(browser, kept.toString(), code, End.SIGN_OUT);
        assertThat(browserLogins.holds(session, kept)).as("signed out").isFalse();
        assertThat(browserLogins.holds(null, kept)).as("no browser's").isTrue();
    }
}
