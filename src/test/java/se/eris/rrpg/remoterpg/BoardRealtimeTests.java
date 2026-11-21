package se.eris.rrpg.remoterpg;

import org.jspecify.annotations.NonNull;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.web.AdminUserController;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.messaging.converter.JacksonJsonMessageConverter;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.lang.reflect.Type;
import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** End to end over real HTTP and WebSocket: login, subscribe, move tokens, receive broadcasts. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class BoardRealtimeTests {

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository appUsers;
    @Autowired
    ParticipantRepository participantRepository;
    @Autowired
    AdminUserController adminUsers;

    private final ObjectMapper json = new ObjectMapper();

    /** Minimal HTTP client that keeps cookies and echoes the XSRF token like the Angular app does. */
    private class Client {
        final CookieManager cookies = new CookieManager();
        final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();
        /** The campaign login this "tab" uses, by participant id; null uses the latest. */
        String participant;

        HttpRequest.Builder request(String path) {
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path));
            return participant == null ? builder : builder.header("X-Participant-Id", participant);
        }

        String xsrf() throws Exception {
            http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/")).build(),
                    HttpResponse.BodyHandlers.discarding());
            return cookies.getCookieStore().getCookies().stream()
                    .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
        }

        JsonNode post(String path, String body) throws Exception {
            HttpResponse<String> response = http.send(
                    request(path)
                            .header("Content-Type", "application/json")
                            .header("X-XSRF-TOKEN", xsrf())
                            .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                    HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
            return json.readTree(response.body());
        }

        JsonNode get(String path) throws Exception {
            HttpResponse<String> response = http.send(request(path).build(),
                    HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
            return json.readTree(response.body());
        }

        /** The map every new campaign starts with. */
        UUID firstMapId(UUID sessionId) throws Exception {
            return UUID.fromString(get("/api/sessions/" + sessionId + "/board").get("maps").get(0).get("id")
                    .asString());
        }

        int status(String path) throws Exception {
            return http.send(request(path).build(), HttpResponse.BodyHandlers.discarding()).statusCode();
        }

        String cookieHeader() {
            return cookies.getCookieStore().getCookies().stream()
                    .map(c -> c.getName() + "=" + c.getValue())
                    .reduce((a, b) -> a + "; " + b).orElse("");
        }

        StompSession connect() throws Exception {
            WebSocketStompClient stomp = new WebSocketStompClient(new StandardWebSocketClient());
            stomp.setMessageConverter(new JacksonJsonMessageConverter());
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            headers.add("Cookie", cookieHeader());
            String query = participant == null ? "" : "?participant=" + participant;
            return stomp.connectAsync("ws://localhost:" + port + "/ws" + query, headers, new StompHeaders(),
                    new StompSessionHandlerAdapter() {
                    }).get(10, TimeUnit.SECONDS);
        }
    }

    private BlockingQueue<JsonNode> subscribe(StompSession session, String destination) {
        BlockingQueue<JsonNode> queue = new LinkedBlockingQueue<>();
        session.subscribe(destination, new StompFrameHandler() {
            @Override
            public @NonNull Type getPayloadType(@NonNull StompHeaders headers) {
                return JsonNode.class;
            }

            @Override
            public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                queue.add((JsonNode) payload);
            }
        });
        return queue;
    }

    private JsonNode next(BlockingQueue<JsonNode> queue) throws Exception {
        JsonNode node = queue.poll(10, TimeUnit.SECONDS);
        assertThat(node).as("expected a message within 10s").isNotNull();
        return node;
    }

    @Test
    void hostingIsOpenByDefault() throws Exception {
        JsonNode status = new Client().get("/api/auth/status");
        assertThat(status.get("loginRequired").asBoolean()).isFalse();
        assertThat(status.get("canHost").asBoolean()).isTrue();
    }

    /** An error goes to the tab that sent the command, not to the participant's other tabs. */
    @Test
    void anErrorGoesOnlyToTheTabThatCausedIt() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        UUID mapId = gm.firstMapId(sessionId);
        StompSession firstTab = gm.connect();
        StompSession secondTab = gm.connect();
        BlockingQueue<JsonNode> firstErrors = subscribe(firstTab, "/user/queue/errors");
        BlockingQueue<JsonNode> secondErrors = subscribe(secondTab, "/user/queue/errors");
        Thread.sleep(500); // let the subscriptions register

        firstTab.send("/app/session/" + sessionId + "/map/" + mapId + "/token/move", json.readTree(
                "{\"tokenId\":\"" + UUID.randomUUID() + "\",\"x\":42,\"y\":43,\"done\":true}"));
        assertThat(next(firstErrors).get("status").asInt()).isEqualTo(404);
        // A command that cannot be read is an error too
        firstTab.send("/app/session/" + sessionId + "/map/" + mapId + "/token/move",
                json.readTree("{\"tokenId\":\"not an id\"}"));
        assertThat(next(firstErrors).get("status").asInt()).isEqualTo(400);

        assertThat(secondErrors.poll(500, TimeUnit.MILLISECONDS)).isNull();
        firstTab.disconnect();
        secondTab.disconnect();
    }

    @Test
    void gmAndPlayerShareTheBoard() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        String joinCode = created.get("joinCode").asString();

        Client player = new Client();
        JsonNode joined = player.post("/api/sessions/join",
                "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Alice\"}");
        String playerId = joined.get("participantId").asString();

        UUID mapId = gm.firstMapId(sessionId);

        StompSession gmWs = gm.connect();
        StompSession playerWs = player.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        BlockingQueue<JsonNode> playerEvents = subscribe(playerWs, "/topic/session/" + sessionId + "/board/players");
        BlockingQueue<JsonNode> playerErrors = subscribe(playerWs, "/user/queue/errors");
        Thread.sleep(500); // let the subscriptions register

        // GM adds a PC token for the player; both sides see it.
        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/token/add", json.readTree(
                "{\"type\":\"PC\",\"label\":\"Alice\",\"x\":10,\"y\":10,\"color\":\"#ff0000\","
                        + "\"ownerParticipantId\":\"" + playerId + "\"}"));
        JsonNode added = next(playerEvents);
        assertThat(added.get("type").asString()).isEqualTo("TOKEN_ADDED");
        assertThat(next(gmEvents).get("type").asString()).isEqualTo("TOKEN_ADDED");
        String tokenId = added.get("token").get("id").asString();

        // The player moves their token; the GM sees it.
        playerWs.send("/app/session/" + sessionId + "/map/" + mapId + "/token/move", json.readTree(
                "{\"tokenId\":\"" + tokenId + "\",\"x\":42,\"y\":43,\"done\":true}"));
        JsonNode moved = next(gmEvents);
        assertThat(moved.get("type").asString()).isEqualTo("TOKEN_MOVED");
        assertThat(moved.get("token").get("x").asDouble()).isEqualTo(42);
        next(playerEvents);

        // The player may not build walls: they get an error and nothing is broadcast.
        playerWs.send("/app/session/" + sessionId + "/map/" + mapId + "/wall/add", json.readTree(
                "{\"kind\":\"WALL\",\"x1\":0,\"y1\":0,\"x2\":100,\"y2\":0}"));
        assertThat(next(playerErrors).get("status").asInt()).isEqualTo(403);
        assertThat(gmEvents.poll(500, TimeUnit.MILLISECONDS)).isNull();

        // Drawing is a rule: first disabled and refused, then allowed by the GM.
        gmWs.send("/app/session/" + sessionId + "/settings", json.readTree(
                "{\"playersMoveAnyPc\":true,\"playersAddTokens\":true,\"playersDraw\":false}"));
        assertThat(next(gmEvents).get("type").asString()).isEqualTo("SETTINGS_CHANGED");
        assertThat(next(playerEvents).get("settings").get("playersDraw").asBoolean()).isFalse();
        playerWs.send("/app/session/" + sessionId + "/map/" + mapId + "/stroke/add", json.readTree(
                "{\"color\":\"#000000\",\"width\":3,\"points\":[0,0,5,5]}"));
        assertThat(next(playerErrors).get("status").asInt()).isEqualTo(403);
        // A client sends only the rule it changes; the others stay as they are
        gmWs.send("/app/session/" + sessionId + "/settings", json.readTree("{\"playersDraw\":true}"));
        assertThat(next(gmEvents).get("type").asString()).isEqualTo("SETTINGS_CHANGED");
        JsonNode settings = next(playerEvents).get("settings");
        assertThat(settings.get("playersDraw").asBoolean()).isTrue();
        assertThat(settings.get("playersMoveAnyPc").asBoolean()).isTrue();
        assertThat(settings.get("playersAddTokens").asBoolean()).isTrue();

        // The player may draw, and everybody sees it, marked as a player drawing.
        playerWs.send("/app/session/" + sessionId + "/map/" + mapId + "/stroke/add", json.readTree(
                "{\"color\":\"#000000\",\"width\":3,\"points\":[0,0,5,5]}"));
        JsonNode playerStroke = next(gmEvents);
        assertThat(playerStroke.get("type").asString()).isEqualTo("STROKE_ADDED");
        assertThat(playerStroke.get("stroke").get("playerDrawn").asBoolean()).isTrue();
        next(playerEvents);

        // The GM draws; the player sees it.
        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/stroke/add", json.readTree(
                "{\"color\":\"#000000\",\"width\":3,\"points\":[0,0,5,5]}"));
        assertThat(next(playerEvents).get("type").asString()).isEqualTo("STROKE_ADDED");

        // A reconnecting client gets everything from the snapshot.
        HttpResponse<String> snapshot = player.http.send(HttpRequest.newBuilder(
                        URI.create("http://localhost:" + port + "/api/sessions/" + sessionId + "/board")).build(),
                HttpResponse.BodyHandlers.ofString());
        JsonNode body = json.readTree(snapshot.body());
        assertThat(body.get("maps")).hasSize(1);
        assertThat(body.get("maps").get(0).get("tokens")).hasSize(1);
        assertThat(body.get("maps").get(0).get("strokes")).hasSize(2);
        assertThat(body.get("joinCode").isNull()).isTrue();

        gmWs.disconnect();
        playerWs.disconnect();
    }

    @Test
    void fogUpdatesUseTheClientFieldName() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        UUID mapId = gm.firstMapId(sessionId);

        StompSession gmWs = gm.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        Thread.sleep(500); // let the subscription register

        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/fog-settings",
                json.readTree("{\"fogEnabled\":true,\"autoRecalculateFog\":false}"));
        JsonNode enabled = next(gmEvents);
        assertThat(enabled.get("type").asString()).isEqualTo("FOG_UPDATED");
        assertThat(enabled.get("fogUpdate")).isNotNull();
        assertThat(next(gmEvents).get("type").asString()).isEqualTo("MAP_UPDATED");

        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/fog/recalculate", "");
        JsonNode recalculated = next(gmEvents);
        assertThat(recalculated.get("type").asString()).isEqualTo("FOG_UPDATED");
        assertThat(recalculated.get("fogUpdate")).isNotNull();

        gmWs.disconnect();
    }

    @Test
    void theGmViewGoesOnlyToThePlayerWhoAskedToFollow() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        String joinCode = created.get("joinCode").asString();
        UUID mapId = gm.firstMapId(sessionId);

        Client asker = new Client();
        asker.post("/api/sessions/join",
                "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Asker\"}");
        Client bystander = new Client();
        bystander.post("/api/sessions/join",
                "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Bystander\"}");

        StompSession gmWs = gm.connect();
        StompSession askerWs = asker.connect();
        StompSession bystanderWs = bystander.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        BlockingQueue<JsonNode> askerView = subscribe(askerWs, "/user/queue/gm-view");
        BlockingQueue<JsonNode> bystanderView = subscribe(bystanderWs, "/user/queue/gm-view");
        Thread.sleep(500); // let the subscriptions register

        // The asker requests to follow; the GM is prompted.
        askerWs.send("/app/session/" + sessionId + "/gm-view/request", "");
        assertThat(next(gmEvents).get("type").asString()).isEqualTo("GM_VIEW_REQUEST");

        // The GM shares their view; only the asker receives it.
        gmWs.send("/app/session/" + sessionId + "/gm-view/publish", json.readTree(
                "{\"mapId\":\"" + mapId + "\",\"centerX\":123,\"centerY\":456,\"scale\":1.5}"));
        JsonNode shared = next(askerView);
        assertThat(shared.get("type").asString()).isEqualTo("GM_VIEW");
        assertThat(shared.get("gmView").get("centerX").asDouble()).isEqualTo(123);
        assertThat(bystanderView.poll(500, TimeUnit.MILLISECONDS)).isNull();

        gmWs.disconnect();
        askerWs.disconnect();
        bystanderWs.disconnect();
    }

    @Test
    void aPingReachesEverybodyAndRapidRepeatsAreDropped() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        UUID mapId = gm.firstMapId(sessionId);
        Client player = new Client();
        String playerId = player.post("/api/sessions/join",
                "{\"joinCode\":\"" + created.get("joinCode").asString() + "\",\"displayName\":\"Alice\"}")
                .get("participantId").asString();

        StompSession gmWs = gm.connect();
        StompSession playerWs = player.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        BlockingQueue<JsonNode> playerEvents = subscribe(playerWs, "/topic/session/" + sessionId + "/board/players");
        Thread.sleep(500); // let the subscriptions register

        String destination = "/app/session/" + sessionId + "/map/" + mapId + "/ping";
        playerWs.send(destination, json.readTree("{\"x\":30,\"y\":40}"));
        playerWs.send(destination, json.readTree("{\"x\":31,\"y\":41}")); // too soon after the other: dropped

        // Inbound messages are handled on a thread pool, so either ping may be the one that gets through.
        JsonNode ping = next(gmEvents);
        assertThat(ping.get("type").asString()).isEqualTo("PING");
        assertThat(ping.get("ping").get("participantId").asString()).isEqualTo(playerId);
        assertThat(ping.get("ping").get("x").asDouble()).isIn(30.0, 31.0);
        assertThat(next(playerEvents).get("type").asString()).isEqualTo("PING");
        assertThat(gmEvents.poll(500, TimeUnit.MILLISECONDS)).isNull();

        gmWs.disconnect();
        playerWs.disconnect();
    }

    @Test
    void aRollReachesEverybodyAHiddenOneOnlyTheGmAndTheRollerAndRapidRepeatsAreRefused() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        Client alice = new Client();
        String aliceId = alice.post("/api/sessions/join",
                "{\"joinCode\":\"" + created.get("joinCode").asString() + "\",\"displayName\":\"Alice\"}")
                .get("participantId").asString();
        Client bob = new Client();
        bob.post("/api/sessions/join",
                "{\"joinCode\":\"" + created.get("joinCode").asString() + "\",\"displayName\":\"Bob\"}");

        StompSession gmWs = gm.connect();
        StompSession aliceWs = alice.connect();
        StompSession bobWs = bob.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        BlockingQueue<JsonNode> playerEvents = subscribe(bobWs, "/topic/session/" + sessionId + "/board/players");
        BlockingQueue<JsonNode> aliceRolls = subscribe(aliceWs, "/user/queue/roll");
        BlockingQueue<JsonNode> bobRolls = subscribe(bobWs, "/user/queue/roll");
        BlockingQueue<JsonNode> aliceErrors = subscribe(aliceWs, "/user/queue/errors");
        Thread.sleep(500); // let the subscriptions register

        String destination = "/app/session/" + sessionId + "/roll";
        aliceWs.send(destination, json.readTree("{\"notation\":\"2d6+1\",\"hidden\":false}"));
        JsonNode rolled = next(playerEvents);
        assertThat(rolled.get("type").asString()).isEqualTo("ROLLED");
        assertThat(rolled.get("roll").get("participantId").asString()).isEqualTo(aliceId);
        assertThat(rolled.get("roll").get("results").get(0).get("total").asInt()).isBetween(3, 13);
        assertThat(next(gmEvents).get("roll").get("name").asString()).isEqualTo("Alice");

        Thread.sleep(300); // past the time between rolls
        aliceWs.send(destination, json.readTree("{\"notation\":\"d20\",\"hidden\":true}"));
        assertThat(next(gmEvents).get("roll").get("hidden").asBoolean()).isTrue();
        assertThat(next(aliceRolls).get("roll").get("notation").asString()).isEqualTo("d20");
        assertThat(playerEvents.poll(500, TimeUnit.MILLISECONDS)).isNull();
        assertThat(bobRolls.poll(100, TimeUnit.MILLISECONDS)).isNull();

        // Two rolls at once: one of them is refused.
        aliceWs.send(destination, json.readTree("{\"notation\":\"d6\",\"hidden\":false}"));
        aliceWs.send(destination, json.readTree("{\"notation\":\"d6\",\"hidden\":false}"));
        assertThat(next(aliceErrors).get("status").asInt()).isEqualTo(429);
        assertThat(next(gmEvents).get("type").asString()).isEqualTo("ROLLED");
        assertThat(gmEvents.poll(500, TimeUnit.MILLISECONDS)).isNull();

        gmWs.disconnect();
        aliceWs.disconnect();
        bobWs.disconnect();
    }

    @Test
    void anonymousUsersAreRejected() throws Exception {
        Client anonymous = new Client();
        assertThat(anonymous.status("/api/me")).isEqualTo(401);
        assertThat(anonymous.status("/api/sessions/" + UUID.randomUUID() + "/board")).isEqualTo(401);
    }

    @Test
    void cannotSubscribeToAnotherSession() throws Exception {
        Client mallory = new Client();
        mallory.post("/api/sessions", "{\"sessionName\":\"Mine\",\"displayName\":\"Mallory\"}");
        Client victim = new Client();
        UUID victimSession = UUID.fromString(victim.post("/api/sessions",
                "{\"sessionName\":\"Theirs\",\"displayName\":\"GM\"}").get("sessionId").asString());

        UUID victimMap = victim.firstMapId(victimSession);
        StompSession ws = mallory.connect();
        BlockingQueue<JsonNode> events = subscribe(ws, "/topic/session/" + victimSession + "/board/gm");
        Thread.sleep(500);
        victim.connect().send("/app/session/" + victimSession + "/map/" + victimMap + "/stroke/clear", "");

        assertThat(events.poll(1, TimeUnit.SECONDS)).isNull();
    }

    @Test
    void playersCannotListenToTheGmTopic() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        Client player = new Client();
        player.post("/api/sessions/join",
                "{\"joinCode\":\"" + created.get("joinCode").asString() + "\",\"displayName\":\"Alice\"}");

        StompSession playerWs = player.connect();
        BlockingQueue<JsonNode> spied = subscribe(playerWs, "/topic/session/" + sessionId + "/board/gm");
        Thread.sleep(500);
        gm.connect().send("/app/session/" + sessionId + "/map/" + gm.firstMapId(sessionId) + "/stroke/clear", "");

        assertThat(spied.poll(1, TimeUnit.SECONDS)).isNull();
    }

    @Test
    void eachTabOfABrowserCanBeInACampaignOfItsOwn() throws Exception {
        Client browser = new Client();
        JsonNode first = browser.post("/api/sessions", "{\"sessionName\":\"First\",\"displayName\":\"GM\"}");
        JsonNode second = browser.post("/api/sessions", "{\"sessionName\":\"Second\",\"displayName\":\"GM\"}");
        String firstGm = first.get("participantId").asString();
        String secondGm = second.get("participantId").asString();
        UUID firstSession = UUID.fromString(first.get("sessionId").asString());

        assertThat(browser.get("/api/me").get("sessionName").asString()).isEqualTo("Second");
        assertThat(browser.get("/api/me/logins").findValuesAsString("sessionName"))
                .containsExactly("Second", "First");
        browser.participant = firstGm;
        assertThat(browser.get("/api/me").get("sessionName").asString()).isEqualTo("First");
        assertThat(browser.get("/api/sessions/" + firstSession + "/board").get("sessionName").asString())
                .isEqualTo("First");
        // A request that cannot carry the header (an <img>, the map picture's fetch) names the tab in its query.
        browser.participant = null;
        assertThat(browser.get("/api/me?participant=" + firstGm).get("sessionName").asString()).isEqualTo("First");
        browser.participant = firstGm;

        // The first campaign's tab gets its board over the WebSocket, though Second was joined later.
        StompSession ws = browser.connect();
        BlockingQueue<JsonNode> events = subscribe(ws, "/topic/session/" + firstSession + "/board/gm");
        Thread.sleep(500);
        ws.send("/app/session/" + firstSession + "/settings", json.readTree(
                "{\"playersMoveAnyPc\":true,\"playersAddTokens\":true,\"playersDraw\":true}"));
        assertThat(next(events).get("type").asString()).isEqualTo("SETTINGS_CHANGED");
        ws.disconnect();

        // Logging out of one campaign keeps the other.
        browser.participant = secondGm;
        browser.post("/api/logout", "");
        assertThat(browser.status("/api/me")).isEqualTo(401);
        browser.participant = firstGm;
        assertThat(browser.get("/api/me").get("sessionName").asString()).isEqualTo("First");
        browser.participant = null;
        assertThat(browser.get("/api/me").get("sessionName").asString()).isEqualTo("First");
        browser.participant = UUID.randomUUID().toString();
        assertThat(browser.status("/api/me")).isEqualTo(401);
    }

    @Test
    void pagesAndTheApiCarryTheContentSecurityPolicy() throws Exception {
        Client browser = new Client();
        for (String path : new String[]{"/", "/api/auth/status"}) {
            HttpResponse<Void> response = browser.http.send(browser.request(path).build(),
                    HttpResponse.BodyHandlers.discarding());
            String policy = response.headers().firstValue("Content-Security-Policy").orElse("");
            assertThat(policy).as(path)
                    .contains("script-src 'self'", "img-src 'self' data: blob:", "frame-ancestors 'none'")
                    .doesNotContain("unsafe-eval");
            // The defaults stay.
            assertThat(response.headers().firstValue("X-Content-Type-Options")).as(path).contains("nosniff");
        }
    }

    @Test
    void aPlayerCannotSendStraightToATopic() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        Client player = new Client();
        player.post("/api/sessions/join",
                "{\"joinCode\":\"" + created.get("joinCode").asString() + "\",\"displayName\":\"Mallory\"}");

        StompSession gmWs = gm.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        BlockingQueue<JsonNode> playersTopic = subscribe(gmWs, "/topic/session/" + sessionId + "/board/players");
        StompSession playerWs = player.connect();
        Thread.sleep(500); // let the subscriptions register

        // A forged roll "by the GM", sent to the topics instead of to a handler: the broker must not pass it on.
        JsonNode forged = json.readTree("{\"type\":\"ROLLED\",\"roll\":{\"total\":20}}");
        playerWs.send("/topic/session/" + sessionId + "/board/players", forged);
        playerWs.send("/topic/session/" + sessionId + "/board/gm", forged);

        assertThat(playersTopic.poll(1, TimeUnit.SECONDS)).isNull();
        assertThat(gmEvents.poll(200, TimeUnit.MILLISECONDS)).isNull();
    }

    @Test
    void aRemovedPlayerIsCutOff() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        Client player = new Client();
        String playerId = player.post("/api/sessions/join",
                "{\"joinCode\":\"" + created.get("joinCode").asString() + "\",\"displayName\":\"Mallory\"}")
                .get("participantId").asString();

        StompSession gmWs = gm.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        StompSession playerWs = player.connect();
        subscribe(playerWs, "/topic/session/" + sessionId + "/board/players");
        Thread.sleep(500); // let the subscriptions register
        assertThat(player.status("/api/sessions/" + sessionId + "/board")).isEqualTo(200);

        gmWs.send("/app/session/" + sessionId + "/participant/" + playerId + "/remove", json.readTree("{}"));
        assertThat(next(gmEvents).get("type").asString()).isEqualTo("PARTICIPANT_REMOVED");

        // The open connection is closed, the login no longer works over HTTP, and a new connection is refused.
        awaitDisconnected(playerWs);
        assertThat(player.status("/api/sessions/" + sessionId + "/board")).isEqualTo(401);
        assertThat(player.status("/api/me")).isEqualTo(401);
        assertThatThrownBy(player::connect).isInstanceOf(ExecutionException.class);
    }

    @Test
    void aRoleChangeReachesEverybody_andTheChangedParticipantReconnectsInTheNewRole() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        String joinCode = created.get("joinCode").asString();
        Client promoted = new Client();
        String promotedId = promoted.post("/api/sessions/join",
                "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Robin\"}").get("participantId").asString();
        Client bystander = new Client();
        bystander.post("/api/sessions/join", "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Sam\"}");

        StompSession gmWs = gm.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        StompSession promotedWs = promoted.connect();
        subscribe(promotedWs, "/topic/session/" + sessionId + "/board/players");
        StompSession bystanderWs = bystander.connect();
        BlockingQueue<JsonNode> playerEvents = subscribe(bystanderWs, "/topic/session/" + sessionId + "/board/players");
        Thread.sleep(500); // let the subscriptions register

        gmWs.send("/app/session/" + sessionId + "/participant/" + promotedId + "/role",
                json.readTree("{\"role\":\"GM\"}"));

        // The change reaches the players too (it used to fail on its way to them, after the GM got it).
        JsonNode seenByPlayers = nextOfType(playerEvents, "PARTICIPANT_UPDATED");
        assertThat(seenByPlayers.get("participant").get("role").asString()).isEqualTo("GM");
        assertThat(nextOfType(gmEvents, "PARTICIPANT_UPDATED")).isNotNull();
        // The promoted player's connection, made as a player, is closed so they come back as a game master.
        awaitDisconnected(promotedWs);
        assertThat(bystanderWs.isConnected()).isTrue();
    }

    /** A player who is dragging their PC, the GM and another player watching, with the PC at (10, 10). */
    private record Dragging(UUID sessionId, UUID mapId, String tokenId, StompSession playerWs,
                            BlockingQueue<JsonNode> gmEvents, BlockingQueue<JsonNode> bystanderEvents) {
    }

    private Dragging dragging() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        String joinCode = created.get("joinCode").asString();
        Client player = new Client();
        String playerId = player.post("/api/sessions/join",
                "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Alice\"}").get("participantId").asString();
        Client bystander = new Client();
        bystander.post("/api/sessions/join", "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Sam\"}");
        UUID mapId = gm.firstMapId(sessionId);

        StompSession gmWs = gm.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        StompSession playerWs = player.connect();
        subscribe(playerWs, "/topic/session/" + sessionId + "/board/players");
        StompSession bystanderWs = bystander.connect();
        BlockingQueue<JsonNode> bystanderEvents = subscribe(bystanderWs,
                "/topic/session/" + sessionId + "/board/players");
        Thread.sleep(500); // let the subscriptions register

        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/token/add", json.readTree(
                "{\"type\":\"PC\",\"label\":\"Alice\",\"x\":10,\"y\":10,\"color\":\"#ff0000\","
                        + "\"ownerParticipantId\":\"" + playerId + "\"}"));
        String tokenId = nextOfType(gmEvents, "TOKEN_ADDED").get("token").get("id").asString();
        nextOfType(bystanderEvents, "TOKEN_ADDED");
        return new Dragging(sessionId, mapId, tokenId, playerWs, gmEvents, bystanderEvents);
    }

    private void move(Dragging d, int x, boolean done) throws Exception {
        d.playerWs().send("/app/session/" + d.sessionId() + "/map/" + d.mapId() + "/token/move", json.readTree(
                "{\"tokenId\":\"" + d.tokenId() + "\",\"x\":" + x + ",\"y\":" + x + ",\"done\":" + done + "}"));
    }

    /** A tab closed mid-drag: everybody shown the drag on its way is sent where the token is stored. */
    @Test
    void aDragWhoseConnectionClosesBeforeItsFinalMoveIsPutBackWhereTheTokenIsStored() throws Exception {
        Dragging d = dragging();
        move(d, 42, false);
        JsonNode underWay = nextOfType(d.bystanderEvents(), "TOKEN_MOVED");
        assertThat(underWay.get("settled").asBoolean()).isFalse();
        assertThat(underWay.get("token").get("x").asDouble()).isEqualTo(42);
        assertThat(nextOfType(d.gmEvents(), "TOKEN_MOVED").get("settled").asBoolean()).isFalse();

        d.playerWs().disconnect();

        for (BlockingQueue<JsonNode> events : List.of(d.bystanderEvents(), d.gmEvents())) {
            JsonNode putRight = nextOfType(events, "TOKEN_MOVED");
            assertThat(putRight.get("settled").asBoolean()).isTrue();
            assertThat(putRight.get("token").get("id").asString()).isEqualTo(d.tokenId());
            assertThat(putRight.get("token").get("x").asDouble()).isEqualTo(10);
            assertThat(putRight.get("token").get("y").asDouble()).isEqualTo(10);
        }
    }

    /** A drag that ended with its final move needs nothing put right when its tab closes. */
    @Test
    void aFinishedDragSendsNothingMoreWhenItsConnectionCloses() throws Exception {
        Dragging d = dragging();
        move(d, 42, false);
        move(d, 50, true);
        assertThat(nextOfType(d.bystanderEvents(), "TOKEN_MOVED").get("settled").asBoolean()).isFalse();
        JsonNode ended = nextOfType(d.bystanderEvents(), "TOKEN_MOVED");
        assertThat(ended.get("settled").asBoolean()).isTrue();
        assertThat(ended.get("token").get("x").asDouble()).isEqualTo(50);

        d.playerWs().disconnect();

        JsonNode after;
        while ((after = d.bystanderEvents().poll(1, TimeUnit.SECONDS)) != null) {
            assertThat(after.get("type").asString()).as("nothing put right").isNotEqualTo("TOKEN_MOVED");
        }
    }

    /** The next event of the type, skipping others (presence updates and the like). */
    private JsonNode nextOfType(BlockingQueue<JsonNode> queue, String type) throws Exception {
        for (int i = 0; i < 20; i++) {
            JsonNode event = next(queue);
            if (type.equals(event.get("type").asString())) {
                return event;
            }
        }
        throw new AssertionError("No " + type + " event");
    }

    private static void awaitDisconnected(StompSession session) throws InterruptedException {
        for (int i = 0; i < 100 && session.isConnected(); i++) {
            Thread.sleep(50);
        }
        assertThat(session.isConnected()).as("the connection was closed").isFalse();
    }

    @Test
    void aBlockedUserIsCutOffInEveryCampaign() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        Client player = new Client();
        UUID playerId = UUID.fromString(player.post("/api/sessions/join",
                "{\"joinCode\":\"" + created.get("joinCode").asString() + "\",\"displayName\":\"Mallory\"}")
                .get("participantId").asString());
        // Mallory is a signed-in user (as if she had joined while signed in with Google).
        AppUser mallory = appUsers.save(new AppUser("mallory-" + playerId + "@example.com",
                "Mallory", "Mallory " + playerId.toString().substring(0, 8)));
        Participant participant = participantRepository.findById(playerId).orElseThrow();
        participant.setUserId(mallory.getId());
        participantRepository.save(participant);

        StompSession playerWs = player.connect();
        subscribe(playerWs, "/topic/session/" + sessionId + "/board/players");
        Thread.sleep(500); // let the subscription register
        assertThat(player.status("/api/me")).isEqualTo(200);

        // A superadmin blocks her on the Users page.
        AppUser root = appUsers.save(new AppUser("root-" + playerId + "@example.com",
                "Root", "Chief " + playerId.toString().substring(0, 8)));
        adminUsers.update(mallory.getId(), new UpdateUserRequest(UserStatus.BLOCKED, null),
                UsernamePasswordAuthenticationToken.authenticated(root, null,
                        List.of(new SimpleGrantedAuthority("ROLE_SUPERADMIN"))),
                new MockHttpServletRequest());

        awaitDisconnected(playerWs);
        assertThat(player.status("/api/me")).isEqualTo(401);
        assertThat(player.status("/api/sessions/" + sessionId + "/board")).isEqualTo(401);
        // Nor does the browser's list of campaigns offer the campaign, with its join code, to go back to
        assertThat(player.get("/api/me/logins")).isEmpty();
    }

    /** A campaign with a game master and a player who joined it, as clients. */
    private record Campaign(UUID sessionId, Client gm, Client player, String playerId) {
    }

    private Campaign campaignWithAPlayer() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        Client player = new Client();
        String playerId = player.post("/api/sessions/join",
                "{\"joinCode\":\"" + created.get("joinCode").asString() + "\",\"displayName\":\"Pat\"}")
                .get("participantId").asString();
        return new Campaign(sessionId, gm, player, playerId);
    }

    @Test
    void loggingATabOutOfItsCampaignClosesItsConnection() throws Exception {
        Campaign campaign = campaignWithAPlayer();
        StompSession playerWs = campaign.player().connect();
        subscribe(playerWs, "/topic/session/" + campaign.sessionId() + "/board/players");
        Thread.sleep(300);

        campaign.player().post("/api/logout", "{}");

        awaitDisconnected(playerWs);
    }

    @Test
    void deletingACampaignCutsEverybodyInItOff() throws Exception {
        Campaign campaign = campaignWithAPlayer();
        StompSession gmWs = campaign.gm().connect();
        StompSession playerWs = campaign.player().connect();
        subscribe(playerWs, "/topic/session/" + campaign.sessionId() + "/board/players");
        Thread.sleep(300);

        HttpResponse<Void> deleted = campaign.gm().http.send(
                campaign.gm().request("/api/admin/sessions/" + campaign.sessionId())
                        .header("X-XSRF-TOKEN", campaign.gm().xsrf()).DELETE().build(),
                HttpResponse.BodyHandlers.discarding());
        assertThat(deleted.statusCode()).isEqualTo(200);

        awaitDisconnected(playerWs);
        awaitDisconnected(gmWs);
    }

    /**
     * A connection opened as a game master whose role was taken away without its connections being closed (a
     * connection that opened at the very moment they were closed): it cannot start listening to the GM topic.
     */
    @Test
    void aConnectionWhoseGameMasterIsAPlayerNowCannotListenToTheGmTopic() throws Exception {
        Campaign campaign = campaignWithAPlayer();
        Participant player = participantRepository.findById(UUID.fromString(campaign.playerId())).orElseThrow();
        player.setRole(Role.GM);
        participantRepository.save(player);
        StompSession coGmWs = campaign.player().connect(); // logged in as a game master
        player.setRole(Role.PLAYER);
        participantRepository.save(player); // ... and made a player again, without its connection being closed

        BlockingQueue<JsonNode> gmTopic = subscribe(coGmWs, "/topic/session/" + campaign.sessionId() + "/board/gm");

        awaitDisconnected(coGmWs);
        assertThat(gmTopic).isEmpty();
    }

    @Test
    void aCommandFromAParticipantRemovedMeanwhileIsDropped() throws Exception {
        Campaign campaign = campaignWithAPlayer();
        StompSession gmWs = campaign.gm().connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + campaign.sessionId() + "/board/gm");
        StompSession playerWs = campaign.player().connect();
        Thread.sleep(300);
        // Removed without its connection being closed, as a connection opening at that very moment would be missed
        participantRepository.deleteById(UUID.fromString(campaign.playerId()));

        UUID mapId = campaign.gm().firstMapId(campaign.sessionId());
        playerWs.send("/app/session/" + campaign.sessionId() + "/map/" + mapId + "/ping",
                json.readTree("{\"x\":1,\"y\":1}"));

        awaitDisconnected(playerWs);
        assertThat(gmEvents.poll(1, TimeUnit.SECONDS)).as("the ping reached nobody").isNull();
    }
}
