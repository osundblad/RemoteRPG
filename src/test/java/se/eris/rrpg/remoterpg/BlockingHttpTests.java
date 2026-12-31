package se.eris.rrpg.remoterpg;

import jakarta.websocket.ContainerProvider;
import jakarta.websocket.WebSocketContainer;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.converter.JacksonJsonMessageConverter;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.ExecutorSubscribableChannel;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CalendarFeeds;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.sql.DataSource;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/**
 * Blocking a user ends every sign-in and campaign login of theirs for good (see AccessControl.md): also one made at the
 * very moment of the block, and a campaign login on a browser signed in as somebody else since, which letting them back
 * in does not bring back. Signs in with Telegram, as Google and Discord record their sign-ins the same way.
 */
@Tag(TestTags.SLOW)
@SignInRequiredTest
class BlockingHttpTests {

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    DataSource dataSource;
    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    SimpUserRegistry connectedUsers;
    @Autowired
    CampaignOrder order;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    @Qualifier("clientInboundChannel")
    ExecutorSubscribableChannel inbound;

    private final ObjectMapper json = new ObjectMapper();
    private static final WebSocketContainer CONTAINER = ContainerProvider.getWebSocketContainer();

    private static long uniqueId() {
        return UniqueIds.next();
    }

    /** Starts a Telegram sign-in on the browser, as the sign-in button does; returns its nonce. */
    private String start(HttpTestClient on) throws Exception {
        HttpResponse<String> response = on.post("/api/auth/telegram/start", "{}");
        assertThat(response.statusCode()).isEqualTo(200);
        return json.readTree(response.body()).get("nonce").asString();
    }

    /** Ends the Telegram sign-in the nonce started with what Telegram signed; returns the answer's status. */
    private int finish(HttpTestClient on, String nonce, Map<String, Object> signed) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("nonce", nonce);
        body.put("result", signed);
        return on.post("/api/auth/telegram", json.writeValueAsString(body)).statusCode();
    }

    private static Map<String, Object> signed(long telegramId, String name) throws Exception {
        return signedByTelegram("123456:test-secret", Instant.now(), telegramId, name);
    }

    private void signIn(HttpTestClient on, long telegramId, String name) throws Exception {
        assertThat(finish(on, start(on), signed(telegramId, name))).isEqualTo(200);
    }

    private AppUser userOf(long telegramId) {
        return identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(telegramId))
                .flatMap(identity -> repository.findById(identity.getUserId())).orElseThrow();
    }

    private AppUser approve(long telegramId, boolean admin) {
        AppUser user = userOf(telegramId);
        user.setStatus(UserStatus.APPROVED);
        user.setAdmin(admin);
        return repository.save(user);
    }

    /** A browser signed in as an approved admin. */
    private HttpTestClient admin() throws Exception {
        HttpTestClient admin = new HttpTestClient(port);
        long id = uniqueId();
        signIn(admin, id, "Ada");
        approve(id, true);
        admin.xsrf();
        return admin;
    }

    private static int setStatus(HttpTestClient admin, UUID userId, UserStatus status) throws Exception {
        return admin.send("PATCH", "/api/admin/users/" + userId, "{\"status\":\"" + status + "\"}").statusCode();
    }

    /** The role the browser's sign-in has now; null when it is signed in as nobody. */
    private static String role(HttpTestClient on) throws Exception {
        JsonNode role = HttpTestClient.json(on.get("/api/auth/status")).get("role");
        return role == null || role.isNull() ? null : role.asString();
    }

    /** Plans a session of the campaign in two days, as its GM. */
    private static void plan(HttpTestClient gm, String gmLogin) throws Exception {
        String planned = "{\"startsAt\":\"" + Instant.now().plus(Duration.ofDays(2)) + "\",\"minutes\":180,"
                + "\"timeZone\":\"Europe/Stockholm\",\"note\":null,\"post\":false}";
        assertThat(gm.post("/api/me/logins/" + gmLogin + "/schedule/sessions", planned).statusCode()).isEqualTo(200);
    }

    /** The calendar at the address, as a calendar fetches it. */
    private String calendar(String path) throws Exception {
        HttpResponse<String> calendar = new HttpTestClient(port).get(path);
        assertThat(calendar.statusCode()).isEqualTo(200);
        return calendar.body();
    }

    /** How many database connections wait for a lock now. */
    private int waitingForLocks() {
        Integer count = jdbc.queryForObject("select count(*) from pg_stat_activity where wait_event_type = 'Lock'"
                + " and datname = current_database()", Integer.class);
        return count == null ? 0 : count;
    }

    private void awaitWaiting(int count) {
        Waits.until(count + " waiting for the lock", () -> waitingForLocks() >= count);
    }

    /**
     * The user signs in while the admin blocks her: the sign-in waits for the block, as both lock her row, and is
     * refused; the block holds, and the sign-in counts for nothing, neither while she is blocked nor once she is let
     * back in. A row lock forces the order that a sign-in at the same moment would hit by chance.
     */
    @Test
    void blockingHoldsAndEndsEverySignInOfTheUserForGood() throws Exception {
        long ullaId = uniqueId();
        HttpTestClient before = new HttpTestClient(port);
        signIn(before, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        assertThat(role(before)).isEqualTo("USER");
        HttpTestClient admin = admin();
        HttpTestClient racing = new HttpTestClient(port);
        String nonce = start(racing);
        Map<String, Object> signed = signed(ullaId, "Ulla");

        int blocked;
        int signedIn;
        try (Connection lock = dataSource.getConnection()) {
            lock.setAutoCommit(false);
            try (PreparedStatement select = lock.prepareStatement("select id from app_user where id = ? for update")) {
                select.setObject(1, ulla);
                select.executeQuery().close();
            }
            CompletableFuture<Integer> block = CompletableFuture.supplyAsync(() -> {
                try {
                    return setStatus(admin, ulla, UserStatus.BLOCKED);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            awaitWaiting(1);
            CompletableFuture<Integer> signIn = CompletableFuture.supplyAsync(() -> {
                try {
                    return finish(racing, nonce, signed);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            awaitWaiting(2);
            lock.commit();
            blocked = block.get();
            signedIn = signIn.get();
        }

        assertThat(blocked).isEqualTo(200);
        assertThat(signedIn).as("the sign-in, made once she is blocked").isEqualTo(403);
        assertThat(repository.findById(ulla).orElseThrow().getStatus()).as("her status afterwards")
                .isEqualTo(UserStatus.BLOCKED);
        assertThat(role(racing)).as("the browser that signed in at the moment of the block").isNull();
        assertThat(role(before)).as("the browser signed in before").isNull();

        assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);
        assertThat(role(racing)).as("the browser that signed in at the moment, once she is let back in").isNull();
        assertThat(role(before)).as("the browser signed in before, once she is let back in").isNull();
        signIn(racing, ullaId, "Ulla");
        assertThat(role(racing)).as("signed in again").isEqualTo("USER");
    }

    /** As the Users page asks it: the status its list showed comes with the one chosen. */
    @Test
    void approvingFromAListThatIsOutOfDateLetsInNobodyBlockedMeanwhile() throws Exception {
        long ullaId = uniqueId();
        signIn(new HttpTestClient(port), ullaId, "Ulla");
        UUID ulla = userOf(ullaId).getId(); // waiting for approval, as the list shows her
        HttpTestClient admin = admin();
        assertThat(setStatus(admin, ulla, UserStatus.BLOCKED)).isEqualTo(200);

        HttpResponse<String> approved = admin.send("PATCH", "/api/admin/users/" + ulla,
                "{\"status\":\"APPROVED\",\"shownStatus\":\"PENDING\"}");

        assertThat(approved.statusCode()).isEqualTo(409);
        assertThat(HttpTestClient.json(approved).get("message").asString()).contains("has been blocked meanwhile");
        assertThat(userOf(ullaId).getStatus()).isEqualTo(UserStatus.BLOCKED);
    }

    /**
     * Ulla signs in on her laptop, makes a campaign (a GM login of hers in the laptop's session) and plans a session;
     * then the laptop signs in with another account, so blocking her cannot end the laptop's session. Her campaign
     * login in it works no more: not while she is blocked (its open connection, the board, the home page's schedule,
     * the list of campaigns), nor once she is let back in. Her calendar's address shows nothing from the block on, also
     * once she is let back in.
     */
    @Test
    void blockingEndsTheUsersCampaignLoginsOnEveryBrowserForGood() throws Exception {
        long ullaId = uniqueId();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        JsonNode created = HttpTestClient.json(laptop.post("/api/sessions", "{\"sessionName\":\"Ulla's game\"}"));
        String gm = created.get("participantId").asString();
        HttpResponse<String> feed = laptop.get("/api/me/calendar-feed");
        assertThat(feed.statusCode()).isEqualTo(200);
        String feedPath = HttpTestClient.json(feed).get("path").asString();
        String planned = "{\"startsAt\":\"" + Instant.now().plus(Duration.ofDays(2)) + "\",\"minutes\":180,"
                + "\"timeZone\":\"Europe/Stockholm\",\"note\":\"planned before\",\"post\":false}";
        assertThat(laptop.post("/api/me/logins/" + gm + "/schedule/sessions", planned).statusCode()).isEqualTo(200);
        assertThat(new HttpTestClient(port).get(feedPath).body()).contains("Ulla's game");

        signIn(laptop, uniqueId(), "Vera"); // the same browser, another account of its own
        assertThat(laptop.get("/api/me/logins").body()).contains(gm);
        StompSession open = opened(connect(laptop, gm)); // her GM tab's
        HttpTestClient admin = admin();
        assertThat(open.isConnected()).as("her GM tab's connection, before she is blocked").isTrue();
        assertThat(setStatus(admin, ulla, UserStatus.BLOCKED)).isEqualTo(200);

        Waits.until("her GM tab's connection to be closed, once she is blocked", Duration.ofSeconds(5),
                () -> !open.isConnected());
        laptop.participant(gm);
        assertThat(laptop.get("/api/sessions/" + created.get("sessionId").asString() + "/board").statusCode())
                .as("her campaign's board while she is blocked").isEqualTo(401);
        laptop.participant(null);

        String plan = "{\"startsAt\":\"" + Instant.now().plus(Duration.ofDays(3)) + "\",\"minutes\":180,"
                + "\"timeZone\":\"Europe/Stockholm\",\"note\":\"planned while blocked\",\"post\":false}";
        assertThat(laptop.post("/api/me/logins/" + gm + "/schedule/sessions", plan).statusCode())
                .as("planning as her GM while she is blocked").isEqualTo(404);
        assertThat(laptop.get("/api/me/logins").body()).as("the laptop's campaigns").doesNotContain(gm);
        HttpResponse<String> calendar = new HttpTestClient(port).get(feedPath);
        assertThat(calendar.statusCode()).isEqualTo(200);
        assertThat(calendar.body()).as("her calendar while she is blocked").doesNotContain("Ulla's game");

        assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);
        laptop.participant(gm);
        assertThat(laptop.get("/api/me").statusCode()).as("her campaign login once she is let back in")
                .isEqualTo(401);
        assertThat(laptop.get("/api/me/logins").body()).doesNotContain(gm);
        assertThat(new HttpTestClient(port).get(feedPath).body()).as("her calendar's address once she is let back in")
                .doesNotContain("Ulla's game");
    }

    /** Opens the board's WebSocket as the browser's campaign login of the participant, without waiting for it. */
    private CompletableFuture<StompSession> connect(HttpTestClient browser, String participant) {
        StandardWebSocketClient client = new StandardWebSocketClient(CONTAINER);
        // The handshake is held on purpose here: longer than the Tomcat client's 5 s
        client.setUserProperties(Map.of("org.apache.tomcat.websocket.IO_TIMEOUT_MS", "60000"));
        WebSocketStompClient stomp = new WebSocketStompClient(client);
        stomp.setMessageConverter(new JacksonJsonMessageConverter());
        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        headers.add("Cookie", browser.cookieHeader());
        return stomp.connectAsync("ws://localhost:" + port + "/ws?participant=" + participant, headers,
                new StompHeaders(), new StompSessionHandlerAdapter() {
                });
    }

    /** Locks the HTTP session row of the browser with the participant's campaign login, on the connection given. */
    private static void lockSessionOf(Connection lock, String participant) throws Exception {
        try (PreparedStatement select = lock.prepareStatement("select s.primary_id from spring_session s"
                + " where exists (select 1 from spring_session_attributes a where a.session_primary_id = s.primary_id"
                + " and a.attribute_name = ?) for update of s")) {
            select.setString(1, "se.eris.rrpg.remoterpg.security.SessionLogin.login." + participant);
            try (var rows = select.executeQuery()) {
                assertThat(rows.next()).as("the browser's HTTP session").isTrue();
            }
        }
    }

    /**
     * The connection, once it has opened. The server checks its login once more as it opens, before it answers the
     * client's CONNECT (see ParticipantSockets), so one that was answered has been let in.
     */
    private static StompSession opened(CompletableFuture<StompSession> connecting) throws Exception {
        StompSession socket = connecting.get(30, TimeUnit.SECONDS);
        assertThat(socket.isConnected()).as("the connection").isTrue();
        return socket;
    }

    /**
     * The connection, if it opened and is still open a moment later; null when it was refused or closed. For one that
     * should be refused or closed: the wait ends as soon as it is, and takes the whole moment only when it is not.
     */
    private static StompSession stillOpen(CompletableFuture<StompSession> connecting) throws Exception {
        StompSession socket;
        try {
            socket = connecting.get(30, TimeUnit.SECONDS);
        } catch (ExecutionException refused) {
            return null;
        }
        return Waits.within(Duration.ofSeconds(2), () -> !socket.isConnected()) ? null : socket;
    }

    /**
     * Blocking a user ends every connection of their campaign logins, also one opening at that very moment, whose
     * handshake checked the login just before the block: it is refused once it opens, also when she has been let
     * back in meanwhile, and the login does not work over HTTP either. A row lock on the browser's HTTP session holds
     * the handshake between its check and the connection's opening, which a handshake at that moment hits by chance.
     * On her own browser, signed in as her (the block ends that HTTP session too), or on one signed in as somebody
     * else since.
     */
    @ParameterizedTest(name = "on her own browser {0}, let back in while it opens {1}")
    @CsvSource({"false, false", "true, false", "false, true"})
    void blockingEndsTheUsersConnectionsForGood(boolean ownBrowser, boolean letBackInMeanwhile) throws Exception {
        long ullaId = uniqueId();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        JsonNode created = HttpTestClient.json(browser.post("/api/sessions", "{\"sessionName\":\"Ulla's game\"}"));
        String gm = created.get("participantId").asString();
        if (!ownBrowser) {
            signIn(browser, uniqueId(), "Vera"); // the same browser, another account of its own
        }
        HttpTestClient admin = admin();

        CompletableFuture<StompSession> connecting;
        try (Connection lock = dataSource.getConnection()) {
            lock.setAutoCommit(false);
            lockSessionOf(lock, gm);
            connecting = connect(browser, gm);
            awaitWaiting(1); // the handshake checked the login, and waits to write the HTTP session
            CompletableFuture<Integer> block = CompletableFuture.supplyAsync(() -> {
                try {
                    return setStatus(admin, ulla, UserStatus.BLOCKED);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            if (ownBrowser) {
                awaitWaiting(2); // the block is saved and her connections closed; ending her sign-in waits
            } else {
                assertThat(block.get(10, TimeUnit.SECONDS)).isEqualTo(200);
                if (letBackInMeanwhile) {
                    assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);
                }
            }
            lock.commit();
            assertThat(block.get(10, TimeUnit.SECONDS)).isEqualTo(200);
        }

        assertThat(stillOpen(connecting)).as("the connection that opened at the moment of the block").isNull();
        if (!letBackInMeanwhile) {
            assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);
        }
        browser.participant(gm);
        assertThat(browser.get("/api/me").statusCode()).as("her login once she is let back in").isEqualTo(401);
        assertThat(stillOpen(connect(browser, gm))).as("a new connection of that login").isNull();
    }

    /**
     * A command that waits for its campaign's turn while its sender is blocked is not carried out once the turn comes,
     * also when the sender's connection had closed before the block.
     */
    @ParameterizedTest(name = "her connection closed before the block {0}")
    @ValueSource(booleans = {false, true})
    void aCommandWaitingWhileItsSenderIsBlockedIsDropped(boolean closedFirst) throws Exception {
        long ullaId = uniqueId();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        JsonNode created = HttpTestClient.json(browser.post("/api/sessions", "{\"sessionName\":\"Ulla's game\"}"));
        String gm = created.get("participantId").asString();
        UUID campaign = UUID.fromString(created.get("sessionId").asString());
        ParticipantPrincipal login = new ParticipantPrincipal(UUID.fromString(gm), campaign, Role.GM);
        var map = TestCampaign.board(snapshots, login, campaign).maps().getFirst();
        HttpTestClient admin = admin();
        StompSession socket = opened(connect(browser, gm));
        String rename = "/app/session/" + campaign + "/map/" + map.id() + "/rename";
        CompletableFuture<Void> letIn = new CompletableFuture<>();
        ChannelInterceptor watching = new ChannelInterceptor() {
            @Override
            public void afterSendCompletion(Message<?> message, MessageChannel channel, boolean sent, Exception ex) {
                if (sent && rename.equals(SimpMessageHeaderAccessor.getDestination(message.getHeaders()))) {
                    letIn.complete(null);
                }
            }
        };
        inbound.addInterceptor(watching);
        CompletableFuture<Integer> block;
        try {
            order.lock(campaign);
            try {
                socket.send(rename, Map.of("name", "Never renamed"));
                letIn.get(10, TimeUnit.SECONDS);
                if (closedFirst) {
                    socket.disconnect();
                    long until = System.nanoTime() + Duration.ofSeconds(10).toNanos();
                    while (connectedUsers.getUser(gm) != null) {
                        assertThat(System.nanoTime()).as("her connection closed").isLessThan(until);
                        Thread.sleep(10);
                    }
                }
                // On a thread of its own: once her connections and sign-ins have ended it waits for the turn too
                block = CompletableFuture.supplyAsync(() -> {
                    try {
                        return setStatus(admin, ulla, UserStatus.BLOCKED);
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                });
                awaitNoSessionWith(gm);
            } finally {
                order.unlock(campaign);
            }
            // Its turn came after the rename's, which by now has been handled or dropped
            assertThat(block.get(10, TimeUnit.SECONDS)).isEqualTo(200);
        } finally {
            inbound.removeInterceptor(watching);
        }

        assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);
        assertThat(TestCampaign.board(snapshots, login, campaign).maps().getFirst().name()).isEqualTo(map.name());
    }

    /** Waits until no browser's HTTP session holds the participant's campaign login: the last a block ends. */
    private void awaitNoSessionWith(String participant) throws InterruptedException {
        long until = System.nanoTime() + Duration.ofSeconds(10).toNanos();
        while (!Integer.valueOf(0).equals(jdbc.queryForObject("select count(*) from spring_session_attributes"
                + " where attribute_name = ?", Integer.class,
                "se.eris.rrpg.remoterpg.security.SessionLogin.login." + participant))) {
            assertThat(System.nanoTime()).as("her sign-in ended").isLessThan(until);
            Thread.sleep(10);
        }
    }

    /**
     * Two admins changing a user at once change her one after the other, each as the one before left her: one lets her
     * back in and the other blocks her again, or both block her; either way she stays blocked, as the later says, and
     * every block counts. A row lock holds both, in that order, as two clicks at the same moment would come.
     */
    @ParameterizedTest(name = "{0}, then {1} and {2} at once")
    @CsvSource({"BLOCKED, APPROVED, BLOCKED", "APPROVED, BLOCKED, BLOCKED"})
    void adminsChangingAUserAtOnceChangeHerOneAfterTheOther(UserStatus before, UserStatus first, UserStatus second)
            throws Exception {
        long ullaId = uniqueId();
        signIn(new HttpTestClient(port), ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        HttpTestClient ada = admin();
        HttpTestClient bea = admin();
        assertThat(setStatus(ada, ulla, before)).isEqualTo(200);

        try (Connection lock = dataSource.getConnection()) {
            lock.setAutoCommit(false);
            try (PreparedStatement select = lock.prepareStatement("select id from app_user where id = ? for update")) {
                select.setObject(1, ulla);
                select.executeQuery().close();
            }
            CompletableFuture<Integer> earlier = CompletableFuture.supplyAsync(() -> {
                try {
                    return setStatus(ada, ulla, first);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            awaitWaiting(1);
            CompletableFuture<Integer> later = CompletableFuture.supplyAsync(() -> {
                try {
                    return setStatus(bea, ulla, second);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            awaitWaiting(2);
            lock.commit();
            assertThat(earlier.get(10, TimeUnit.SECONDS)).isEqualTo(200);
            assertThat(later.get(10, TimeUnit.SECONDS)).isEqualTo(200);
        }

        AppUser after = repository.findById(ulla).orElseThrow();
        assertThat(after.getStatus()).isEqualTo(UserStatus.BLOCKED);
        assertThat(after.getTimesBlocked()).as("blocked twice in all").isEqualTo(2);
    }

    /**
     * Ulla's calendar address shows her sessions only if it was made since she was last blocked: one she asks for at
     * the moment she is blocked (let in before the block, made once it is in, which a row of the test's own holds until
     * then) shows nothing, also once she is let back in, when she is given a new one that does. Asking for her address,
     * or for a new one in place of it.
     */
    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = {"/api/me/calendar-feed", "/api/me/calendar-feed/new"})
    void aCalendarAddressShowsSessionsOnlyIfMadeSinceTheUsersLastBlock(String asked) throws Exception {
        long ullaId = uniqueId();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        JsonNode created = HttpTestClient.json(laptop.post("/api/sessions", "{\"sessionName\":\"Ulla's game\"}"));
        plan(laptop, created.get("participantId").asString());
        HttpTestClient admin = admin();

        CompletableFuture<HttpResponse<String>> asking;
        try (Connection held = dataSource.getConnection()) {
            held.setAutoCommit(false);
            try (PreparedStatement insert = held.prepareStatement(
                    "insert into calendar_feed (id, token, user_id, created_at) values (?, ?, ?, now())")) {
                insert.setObject(1, UUID.randomUUID());
                insert.setString(2, "held" + UUID.randomUUID().toString().replace("-", ""));
                insert.setObject(3, ulla);
                insert.executeUpdate();
            }
            asking = CompletableFuture.supplyAsync(() -> {
                try {
                    return asked.endsWith("/new") ? laptop.post(asked, "") : laptop.get(asked);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            awaitWaiting(1); // her address is being made, and waits for the test's row
            assertThat(setStatus(admin, ulla, UserStatus.BLOCKED)).isEqualTo(200);
            held.rollback();
        }
        HttpResponse<String> answer = asking.get(10, TimeUnit.SECONDS);
        assertThat(answer.statusCode()).isEqualTo(200);
        String made = HttpTestClient.json(answer).get("path").asString();
        assertThat(calendar(made)).as("while she is blocked").doesNotContain("Ulla's game");
        assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);

        assertThat(calendar(made)).as("once she is let back in").doesNotContain("Ulla's game");
        signIn(laptop, ullaId, "Ulla");
        String now = HttpTestClient.json(laptop.get("/api/me/calendar-feed")).get("path").asString();
        assertThat(now).as("the address she is given now").isNotEqualTo(made);
        assertThat(calendar(now)).contains("Ulla's game");
    }

    /**
     * A guest's calendar address, made before the guest signed in and became Ulla's (joining again with the guest's
     * rejoin key), shows nothing from then on (whoever held the guest's login may hold it too), nor once she has been
     * blocked and let back in; signed in, she is given her own.
     */
    @Test
    void aGuestsCalendarAddressShowsNothingOnceTheGuestIsAUsersPlace() throws Exception {
        long ginaId = uniqueId();
        HttpTestClient gina = new HttpTestClient(port);
        signIn(gina, ginaId, "Gina");
        approve(ginaId, false);
        JsonNode created = HttpTestClient.json(gina.post("/api/sessions", "{\"sessionName\":\"Gina's game\"}"));
        String joinCode = created.get("joinCode").asString();
        plan(gina, created.get("participantId").asString());

        HttpTestClient phone = new HttpTestClient(port);
        JsonNode joined = HttpTestClient.json(phone.post("/api/sessions/join",
                "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Ulla\",\"rejoinKey\":null}"));
        String guest = joined.get("participantId").asString();
        String feed = HttpTestClient.json(phone.get("/api/me/logins/" + guest + "/calendar-feed")).get("path")
                .asString();
        assertThat(calendar(feed)).as("the guest's").contains("Gina's game");
        long ullaId = uniqueId();
        signIn(phone, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        JsonNode again = HttpTestClient.json(phone.post("/api/sessions/join", "{\"joinCode\":\"" + joinCode
                + "\",\"displayName\":\"Ulla\",\"rejoinKey\":\"" + joined.get("rejoinKey").asString() + "\"}"));
        assertThat(again.get("participantId").asString()).as("the guest, hers now").isEqualTo(guest);
        assertThat(calendar(feed)).as("once the guest is hers").doesNotContain("Gina's game");
        JsonNode hers = HttpTestClient.json(phone.get("/api/me/logins/" + guest + "/calendar-feed"));
        assertThat(hers.get("kind").asString()).as("signed in as her").isEqualTo("ACCOUNT");
        assertThat(calendar(hers.get("path").asString())).contains("Gina's game");

        HttpTestClient admin = admin();
        assertThat(setStatus(admin, ulla, UserStatus.BLOCKED)).isEqualTo(200);
        assertThat(calendar(feed)).as("while she is blocked").doesNotContain("Gina's game");
        assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);
        assertThat(calendar(feed)).as("once she is let back in").doesNotContain("Gina's game");
    }

    /**
     * A new calendar address asked for as Ulla is blocked, by a request let in as her before the block, is not made
     * once the block is in (the ending of the address in use, which a row lock of the test's holds, waits until then),
     * also when she has been let back in meanwhile; the one it replaced shows nothing, and once she is let back in she
     * is given a new one. Asked for as signed in as her (the address of all her campaigns), or with her campaign login
     * on a browser signed in as somebody else (the address of that campaign alone).
     */
    @ParameterizedTest(name = "with her campaign login {0}, let back in meanwhile {1}")
    @CsvSource({"false, false", "false, true", "true, false", "true, true"})
    void noCalendarAddressIsMadeForAUserOnceHerBlockIsIn(boolean campaignLogin, boolean letBackInMeanwhile)
            throws Exception {
        long ullaId = uniqueId();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        JsonNode created = HttpTestClient.json(laptop.post("/api/sessions", "{\"sessionName\":\"Ulla's game\"}"));
        String gm = created.get("participantId").asString();
        plan(laptop, gm);
        if (campaignLogin) {
            signIn(laptop, uniqueId(), "Vera"); // the same browser, another account of its own
        }
        String asked = campaignLogin ? "/api/me/logins/" + gm + "/calendar-feed" : "/api/me/calendar-feed";
        String before = HttpTestClient.json(laptop.get(asked)).get("path").asString();
        assertThat(calendar(before)).contains("Ulla's game");
        HttpTestClient admin = admin();

        CompletableFuture<HttpResponse<String>> renewing;
        try (Connection lock = dataSource.getConnection()) {
            lock.setAutoCommit(false);
            try (PreparedStatement select = lock.prepareStatement("select id from calendar_feed where "
                    + (campaignLogin ? "participant_id" : "user_id") + " = ? and replaced_at is null for update")) {
                select.setObject(1, campaignLogin ? UUID.fromString(gm) : ulla);
                try (var rows = select.executeQuery()) {
                    assertThat(rows.next()).as("the address in use").isTrue();
                }
            }
            renewing = CompletableFuture.supplyAsync(() -> {
                try {
                    return laptop.post(asked + "/new", "");
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            awaitWaiting(1); // let in as her; ending the address in use waits
            assertThat(setStatus(admin, ulla, UserStatus.BLOCKED)).isEqualTo(200);
            if (letBackInMeanwhile) {
                assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);
            }
            lock.commit();
        }
        assertThat(renewing.get(10, TimeUnit.SECONDS).statusCode()).as("the new address asked for").isEqualTo(404);
        assertThat(calendar(before)).as("the one it replaced").doesNotContain("Ulla's game");

        if (!letBackInMeanwhile) {
            assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);
        }
        assertThat(calendar(before)).as("once she is let back in").doesNotContain("Ulla's game");
        signIn(laptop, ullaId, "Ulla");
        if (campaignLogin) {
            // A campaign login of hers made since she was let back in, on a browser signed in as somebody else
            assertThat(laptop.post("/api/me/logins/" + gm, "").statusCode()).isEqualTo(200);
            signIn(laptop, uniqueId(), "Vera");
        }
        HttpResponse<String> now = laptop.get(asked);
        assertThat(now.statusCode()).isEqualTo(200);
        String address = HttpTestClient.json(now).get("path").asString();
        assertThat(address).as("the address she is given now").isNotEqualTo(before);
        assertThat(calendar(address)).contains("Ulla's game");
        if (!campaignLogin) {
            assertThat(HttpTestClient.json(laptop.get("/api/me/logins/" + gm + "/calendar-feed")).get("path")
                    .asString()).as("the same, asked for from her campaign, signed in as her").isEqualTo(address);
        }
    }

    /**
     * A user's calendar of all her campaigns is given only to a browser signed in as her: a campaign login of a place
     * of hers on a browser signed in as somebody else since (her tablet, which she lends to Vera) is given the calendar
     * of that campaign alone, and making a new one ends none of hers.
     */
    @Test
    void aUsersCalendarOfAllHerCampaignsIsGivenOnlyToABrowserSignedInAsHer() throws Exception {
        long ginaId = uniqueId();
        HttpTestClient gina = new HttpTestClient(port);
        signIn(gina, ginaId, "Gina");
        approve(ginaId, false);
        JsonNode ginas = HttpTestClient.json(gina.post("/api/sessions", "{\"sessionName\":\"Gina's game\"}"));
        String join = "{\"joinCode\":\"" + ginas.get("joinCode").asString() + "\",\"displayName\":\"Ulla\"}";
        plan(gina, ginas.get("participantId").asString());
        long ullaId = uniqueId();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, ullaId, "Ulla");
        approve(ullaId, false);
        JsonNode ullas = HttpTestClient.json(laptop.post("/api/sessions", "{\"sessionName\":\"Ulla's own game\"}"));
        plan(laptop, ullas.get("participantId").asString());
        String place = HttpTestClient.json(laptop.post("/api/sessions/join", join)).get("participantId").asString();
        HttpTestClient tablet = new HttpTestClient(port);
        signIn(tablet, ullaId, "Ulla");
        assertThat(HttpTestClient.json(tablet.post("/api/sessions/join", join)).get("participantId").asString())
                .as("her place").isEqualTo(place);
        signIn(tablet, uniqueId(), "Vera"); // the same browser, another account of its own

        JsonNode hers = HttpTestClient.json(laptop.get("/api/me/logins/" + place + "/calendar-feed"));
        assertThat(hers.get("kind").asString()).as("signed in as her").isEqualTo("ACCOUNT");
        String herAddress = hers.get("path").asString();
        assertThat(calendar(herAddress)).contains("Ulla's own game", "Gina's game");

        JsonNode schedule = HttpTestClient.json(tablet.get("/api/me/logins/" + place + "/schedule"));
        assertThat(schedule.get("account").asBoolean()).as("the place, with a campaign login only").isFalse();
        JsonNode given = HttpTestClient.json(tablet.get("/api/me/logins/" + place + "/calendar-feed"));
        assertThat(given.get("kind").asString()).isEqualTo("GAME");
        assertThat(calendar(given.get("path").asString())).contains("Gina's game").doesNotContain("Ulla's own game");
        JsonNode renewed = HttpTestClient.json(tablet.post("/api/me/logins/" + place + "/calendar-feed/new", ""));
        assertThat(renewed.get("kind").asString()).isEqualTo("GAME");
        assertThat(calendar(herAddress)).as("hers, after the campaign login made a new one")
                .contains("Ulla's own game", "Gina's game");
        assertThat(HttpTestClient.json(laptop.get("/api/me/calendar-feed")).get("path").asString())
                .isEqualTo(herAddress);
    }

    /**
     * Once a user has taken over a guest's place (joining with its rejoin key while signed in), the logins of it made
     * before on other browsers (here the GM's, made with the rejoin key the GM got for the guest, and the guest's own)
     * work no more, over HTTP or WebSocket, and their connections are closed; the user's, made since, works. The
     * calendar address the guest's place was given shows nothing from then on; one the user's place is given since, on
     * a browser of hers signed in as somebody else, shows the campaign.
     */
    @Test
    void aGuestsPlaceTakenOverByAUserIsReachedOnlyWithLoginsMadeSince() throws Exception {
        long ginaId = uniqueId();
        HttpTestClient gina = new HttpTestClient(port);
        signIn(gina, ginaId, "Gina");
        approve(ginaId, false);
        JsonNode ginas = HttpTestClient.json(gina.post("/api/sessions", "{\"sessionName\":\"Gina's game\"}"));
        String campaign = ginas.get("sessionId").asString();
        String joinCode = ginas.get("joinCode").asString();
        plan(gina, ginas.get("participantId").asString());
        HttpTestClient phone = new HttpTestClient(port); // Ulla, as a guest
        String place = HttpTestClient.json(phone.post("/api/sessions/join",
                "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Ulla\",\"rejoinKey\":null}"))
                .get("participantId").asString();
        String guests = HttpTestClient.json(phone.get("/api/me/logins/" + place + "/calendar-feed")).get("path")
                .asString();
        assertThat(calendar(guests)).as("the guest's calendar").contains("Gina's game");
        gina.participant(ginas.get("participantId").asString());
        String key = HttpTestClient.json(gina.post("/api/sessions/" + campaign + "/participants/" + place
                + "/rejoin-key", "")).get("rejoinKey").asString();
        String rejoin = "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Ulla\",\"rejoinKey\":\"" + key + "\"}";
        HttpTestClient incognito = new HttpTestClient(port); // Gina, signed in as nobody
        assertThat(HttpTestClient.json(incognito.post("/api/sessions/join", rejoin)).get("participantId").asString())
                .isEqualTo(place);
        StompSession before = opened(connect(incognito, place)); // the GM's, as the guest's place

        long ullaId = uniqueId();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, ullaId, "Ulla");
        approve(ullaId, false);
        assertThat(before.isConnected()).as("the GM's connection, before the place is hers").isTrue();
        assertThat(HttpTestClient.json(laptop.post("/api/sessions/join", rejoin)).get("participantId").asString())
                .as("the place, hers now").isEqualTo(place);

        Waits.until("the GM's connection from before to be closed", Duration.ofSeconds(5), () -> !before.isConnected());
        for (HttpTestClient earlier : List.of(incognito, phone)) {
            earlier.participant(place);
            assertThat(earlier.get("/api/me").statusCode()).as("a login from before").isEqualTo(401);
            assertThat(earlier.get("/api/me/logins").body()).doesNotContain(place);
            assertThat(earlier.get("/api/me/logins/" + place + "/schedule").statusCode()).isIn(401, 404);
            assertThat(stillOpen(connect(earlier, place))).as("a connection with a login from before").isNull();
        }
        laptop.participant(place);
        assertThat(laptop.get("/api/me").statusCode()).as("hers").isEqualTo(200);
        opened(connect(laptop, place)); // with hers

        assertThat(calendar(guests)).as("the guest's calendar, once the place is hers").doesNotContain("Gina's game");
        HttpTestClient tablet = new HttpTestClient(port);
        signIn(tablet, ullaId, "Ulla");
        assertThat(HttpTestClient.json(tablet.post("/api/sessions/join", rejoin)).get("participantId").asString())
                .isEqualTo(place);
        signIn(tablet, uniqueId(), "Vera"); // the same browser, another account of its own
        JsonNode given = HttpTestClient.json(tablet.get("/api/me/logins/" + place + "/calendar-feed"));
        assertThat(given.get("kind").asString()).isEqualTo("GAME");
        assertThat(given.get("path").asString()).isNotEqualTo(guests);
        assertThat(calendar(given.get("path").asString())).as("her place's, since").contains("Gina's game");
    }

    /**
     * Two requests make Ulla's address at the same moment, one let in as her before her block and one since she was let
     * back in (the test's own row, held until then, stands for one of them): the request from before is given neither,
     * and hers is given one that shows her sessions, made anew in place of the one from before.
     */
    @ParameterizedTest(name = "the request from before the block: {0}")
    @ValueSource(booleans = {true, false})
    void anAddressMadeAtTheSameMomentIsGivenOnlyToARequestLetInAsItWasMade(boolean requestFromBefore)
            throws Exception {
        long ullaId = uniqueId();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        JsonNode created = HttpTestClient.json(laptop.post("/api/sessions", "{\"sessionName\":\"Ulla's game\"}"));
        plan(laptop, created.get("participantId").asString());
        HttpTestClient admin = admin();
        String held = "held" + UUID.randomUUID().toString().replace("-", "");

        CompletableFuture<HttpResponse<String>> asking = null;
        try (Connection other = dataSource.getConnection()) {
            other.setAutoCommit(false);
            try (PreparedStatement insert = other.prepareStatement("insert into calendar_feed (id, token, user_id,"
                    + " created_at, times_blocked) values (?, ?, ?, now(), ?)")) {
                insert.setObject(1, UUID.randomUUID());
                insert.setString(2, held);
                insert.setObject(3, ulla);
                insert.setInt(4, requestFromBefore ? 1 : 0); // made since she was let back in, or before her block
                insert.executeUpdate();
            }
            if (requestFromBefore) {
                asking = asking(laptop);
                awaitWaiting(1); // let in as her, and making her address waits for the test's row
            }
            assertThat(setStatus(admin, ulla, UserStatus.BLOCKED)).isEqualTo(200);
            assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);
            if (!requestFromBefore) {
                signIn(laptop, ullaId, "Ulla");
                asking = asking(laptop);
                awaitWaiting(1);
            }
            other.commit();
        }

        HttpResponse<String> answer = asking.get(10, TimeUnit.SECONDS);
        if (requestFromBefore) {
            assertThat(answer.statusCode()).as("the request from before the block").isEqualTo(404);
            assertThat(calendar(CalendarFeeds.PATH + "?key=" + held)).as("hers").contains("Ulla's game");
        } else {
            assertThat(answer.statusCode()).isEqualTo(200);
            String hers = HttpTestClient.json(answer).get("path").asString();
            assertThat(hers).as("hers, made anew").doesNotContain(held);
            assertThat(calendar(hers)).contains("Ulla's game");
            assertThat(calendar(CalendarFeeds.PATH + "?key=" + held)).as("the one from before")
                    .doesNotContain("Ulla's game");
        }
    }

    /**
     * A way to sign in added to the account (under "Ways to sign in...", as whoever held a sign-in of theirs may have)
     * goes with a block: the browsers signed in with it are signed out, and once the user is let back in it is an
     * account of its own. The first way stays theirs.
     */
    @Test
    void aWayToSignInAddedToTheAccountGoesWithABlock() throws Exception {
        long ullaId = uniqueId();
        long addedId = uniqueId();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        assertThat(laptop.post("/api/auth/link", "{}").statusCode()).isEqualTo(200);
        signIn(laptop, addedId, "Added");
        assertThat(userOf(addedId).getId()).as("the way added").isEqualTo(ulla);
        HttpTestClient admin = admin();

        assertThat(setStatus(admin, ulla, UserStatus.BLOCKED)).isEqualTo(200);

        assertThat(role(laptop)).as("the browser signed in with the way added").isNull();
        assertThat(identities.findByUserIdIn(List.of(ulla))).extracting(UserIdentity::getSubject)
                .containsExactly(String.valueOf(ullaId));

        assertThat(setStatus(admin, ulla, UserStatus.APPROVED)).isEqualTo(200);
        HttpTestClient other = new HttpTestClient(port);
        signIn(other, addedId, "Added");
        assertThat(role(other)).isEqualTo("PENDING");
        assertThat(userOf(addedId).getId()).isNotEqualTo(ulla);
        HttpTestClient again = new HttpTestClient(port);
        signIn(again, ullaId, "Ulla");
        assertThat(role(again)).as("the first way").isEqualTo("USER");
    }

    /** Asks for the browser's user's calendar address, without waiting for the answer. */
    private static CompletableFuture<HttpResponse<String>> asking(HttpTestClient browser) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return browser.get("/api/me/calendar-feed");
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
    }
}
