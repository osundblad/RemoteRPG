package se.eris.rrpg.remoterpg;

import jakarta.websocket.ContainerProvider;
import jakarta.websocket.WebSocketContainer;
import org.jspecify.annotations.NonNull;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.converter.JacksonJsonMessageConverter;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.broker.SimpleBrokerMessageHandler;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.messaging.simp.user.SimpSession;
import org.springframework.messaging.simp.user.SimpUser;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.lang.reflect.Type;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

/** End to end over real HTTP and WebSocket: login, subscribe, move tokens, receive broadcasts. */
@ApplicationTest
class BoardRealtimeTests {

    @LocalServerPort
    int port;
    @Autowired
    ParticipantRepository participantRepository;
    @Autowired
    SimpUserRegistry userRegistry;
    @Autowired
    SimpleBrokerMessageHandler broker;

    private final ObjectMapper json = new ObjectMapper();

    /** The largest message the test's clients take, as a browser takes any: more than the server's events come to. */
    private static final int MAX_RECEIVED = 1024 * 1024;
    /** The test's clients' WebSocket container, which takes messages up to {@link #MAX_RECEIVED}. */
    private static final WebSocketContainer CONTAINER = ContainerProvider.getWebSocketContainer();

    static {
        CONTAINER.setDefaultMaxTextMessageBufferSize(MAX_RECEIVED);
    }

    /**
     * A browser (see {@link HttpTestClient}) that opens the app's WebSocket as the tab of a campaign login, and knows
     * the participant it last created or joined a campaign as: the login a tab without one of its own uses.
     */
    private class Client {
        final HttpTestClient browser = new HttpTestClient(port);
        /** The campaign login this "tab" uses, by participant id; null uses the latest. */
        String participant;
        /** The participant this browser last created or joined a campaign as. */
        String latest;

        HttpRequest.Builder request(String path) {
            browser.participant(participant);
            return browser.request(path);
        }

        String xsrf() throws Exception {
            return browser.xsrf();
        }

        JsonNode post(String path, String body) throws Exception {
            browser.participant(participant);
            HttpResponse<String> response = browser.post(path, body);
            assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
            JsonNode node = HttpTestClient.json(response);
            if (node.has("participantId")) {
                latest = node.get("participantId").asString();
            }
            return node;
        }

        JsonNode get(String path) throws Exception {
            HttpResponse<String> response = browser.send(request(path).build(), HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
            return HttpTestClient.json(response);
        }

        /** The map every new campaign starts with. */
        UUID firstMapId(UUID sessionId) throws Exception {
            return UUID.fromString(get("/api/sessions/" + sessionId + "/board").get("maps").get(0).get("id")
                    .asString());
        }

        int status(String path) throws Exception {
            return browser.send(request(path).build(), HttpResponse.BodyHandlers.discarding()).statusCode();
        }

        StompSession connect() throws Exception {
            WebSocketStompClient stomp = new WebSocketStompClient(new StandardWebSocketClient(CONTAINER));
            stomp.setInboundMessageSizeLimit(MAX_RECEIVED);
            stomp.setMessageConverter(new JacksonJsonMessageConverter());
            WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
            headers.add("Cookie", browser.cookieHeader());
            String query = participant == null ? "" : "?participant=" + participant;
            StompSession session = stomp.connectAsync("ws://localhost:" + port + "/ws" + query, headers,
                    new StompHeaders(), new StompSessionHandlerAdapter() {
                    }).get(10, TimeUnit.SECONDS);
            logins.put(session, participant == null ? latest : participant);
            return session;
        }
    }

    /** The participant each connection is logged in as: the name its user has on the server. */
    private final Map<StompSession, String> logins = new ConcurrentHashMap<>();

    /** The server's subscriptions that {@link #subscribe} has found, as "session id/subscription id/destination". */
    private final Set<String> found = ConcurrentHashMap.newKeySet();

    /**
     * Subscribes to the destination and waits until the broker has the subscription, so that what is sent there from
     * now on reaches it.
     */
    private BlockingQueue<JsonNode> subscribe(StompSession session, String destination) {
        BlockingQueue<JsonNode> queue = new LinkedBlockingQueue<>();
        String subscription = listen(session, destination, queue).getSubscriptionId();
        String login = logins.get(session);
        await("the subscription to " + destination).atMost(Duration.ofSeconds(10)).pollInterval(Duration.ofMillis(5))
                .until(() -> foundOnServer(login, destination, subscription));
        return queue;
    }

    /**
     * Whether one of the login's connections, not one found before, has the subscription in the broker. A
     * subscription to a user's queue is the broker's to that queue of the connection (/queue/x-user{session id}).
     */
    private boolean foundOnServer(String login, String destination, String subscription) {
        SimpUser user = userRegistry.getUser(login);
        if (user == null) {
            return false;
        }
        for (SimpSession session : user.getSessions()) {
            String key = session.getId() + "/" + subscription + "/" + destination;
            String inBroker = destination.startsWith("/user/")
                    ? destination.substring("/user".length()) + "-user" + session.getId() : destination;
            SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
            headers.setDestination(inBroker);
            List<String> subscriptions = broker.getSubscriptionRegistry()
                    .findSubscriptions(MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders()))
                    .getOrDefault(session.getId(), List.of());
            if (subscriptions.contains(subscription) && found.add(key)) {
                return true;
            }
        }
        return false;
    }

    /** Subscribes to the destination, without waiting: for a subscription that is to be refused. */
    private BlockingQueue<JsonNode> listen(StompSession session, String destination) {
        BlockingQueue<JsonNode> queue = new LinkedBlockingQueue<>();
        listen(session, destination, queue);
        return queue;
    }

    private static StompSession.Subscription listen(StompSession session, String destination,
                                                    BlockingQueue<JsonNode> queue) {
        return session.subscribe(destination, new StompFrameHandler() {
            @Override
            public @NonNull Type getPayloadType(@NonNull StompHeaders headers) {
                return JsonNode.class;
            }

            @Override
            public void handleFrame(@NonNull StompHeaders headers, Object payload) {
                queue.add((JsonNode) payload);
            }
        });
    }

    /** The events of the queue until the first of the type, which is taken too but not returned. */
    private List<JsonNode> before(BlockingQueue<JsonNode> queue, String type) throws Exception {
        List<JsonNode> events = new ArrayList<>();
        for (JsonNode event = next(queue); !type.equals(event.get("type").asString()); event = next(queue)) {
            events.add(event);
        }
        return events;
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

        firstTab.send("/app/session/" + sessionId + "/map/" + mapId + "/token/move", json.readTree(
                "{\"tokenId\":\"" + UUID.randomUUID() + "\",\"x\":42,\"y\":43,\"done\":true}"));
        assertThat(next(firstErrors).get("status").asInt()).isEqualTo(404);
        // A command that cannot be read is an error too
        firstTab.send("/app/session/" + sessionId + "/map/" + mapId + "/token/move",
                json.readTree("{\"tokenId\":\"not an id\"}"));
        assertThat(next(firstErrors).get("status").asInt()).isEqualTo(400);

        // The second tab's own error is the first it gets: none of the first tab's came to it
        secondTab.send("/app/session/" + sessionId + "/map/" + mapId + "/token/move",
                json.readTree("{\"tokenId\":\"not an id\"}"));
        assertThat(next(secondErrors).get("status").asInt()).isEqualTo(400);
        firstTab.disconnect();
        secondTab.disconnect();
    }

    @Test
    void theTabThatAddsTokensOrObjectsWithARequestIdIsToldTheirIds_andNoOtherTab() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        UUID mapId = gm.firstMapId(sessionId);
        StompSession firstTab = gm.connect();
        StompSession secondTab = gm.connect();
        BlockingQueue<JsonNode> events = subscribe(firstTab, "/topic/session/" + sessionId + "/board/gm");
        BlockingQueue<JsonNode> firstAdded = subscribe(firstTab, "/user/queue/added");
        BlockingQueue<JsonNode> secondAdded = subscribe(secondTab, "/user/queue/added");
        BlockingQueue<JsonNode> firstErrors = subscribe(firstTab, "/user/queue/errors");
        String map = "/app/session/" + sessionId + "/map/" + mapId;
        String orc = "{\"type\":\"NPC\",\"label\":\"Orc\",\"x\":105,\"y\":105,\"color\":\"#ff0000\"}";

        // Without a request id, nobody is told: the first reply is the one asked for below.
        firstTab.send(map + "/token/add", json.readTree(orc));
        assertThat(next(events).get("type").asString()).isEqualTo("TOKEN_ADDED");
        UUID request = UUID.randomUUID();
        firstTab.send(withRequestId(map + "/token/add", request), json.readTree(orc));
        JsonNode token = next(events);
        assertThat(token.get("type").asString()).isEqualTo("TOKEN_ADDED");
        JsonNode reply = next(firstAdded);
        assertThat(reply.get("requestId").asString()).isEqualTo(request.toString());
        assertThat(reply.get("things")).hasSize(1);
        assertThat(reply.get("things").get(0).get("id").asString()).isEqualTo(token.get("token").get("id").asString());
        assertThat(reply.get("things").get(0).get("x").asDouble()).isEqualTo(token.get("token").get("x").asDouble());
        assertThat(reply.get("things").get(0).get("y").asDouble()).isEqualTo(token.get("token").get("y").asDouble());

        // Copies from another map: all of them in one reply.
        firstTab.send("/app/session/" + sessionId + "/maps/add", json.readTree("{\"name\":\"Cellar\"}"));
        JsonNode mapAdded = next(events);
        assertThat(mapAdded.get("type").asString()).isEqualTo("MAP_ADDED");
        UUID cellar = UUID.fromString(mapAdded.get("mapId").asString());
        UUID copying = UUID.randomUUID();
        firstTab.send(withRequestId("/app/session/" + sessionId + "/map/" + cellar + "/token/copy", copying),
                json.readTree("{\"tokenIds\":[\"" + token.get("token").get("id").asString() + "\"],"
                        + "\"x\":210,\"y\":210}"));
        JsonNode copied = next(firstAdded);
        assertThat(copied.get("requestId").asString()).isEqualTo(copying.toString());
        assertThat(copied.get("things")).hasSize(1);
        assertThat(copied.get("things").get(0).get("id").asString())
                .isNotEqualTo(token.get("token").get("id").asString());

        // An object, from the second tab: the second tab is told, and the first one's next reply is its own.
        UUID crate = UUID.randomUUID();
        secondTab.send(withRequestId(map + "/object/add", crate), json.readTree(
                "{\"name\":\"Crate\",\"x\":300,\"y\":300,\"width\":1,\"height\":1,\"round\":false}"));
        JsonNode object = next(secondAdded);
        assertThat(object.get("requestId").asString()).isEqualTo(crate.toString());
        assertThat(object.get("things")).hasSize(1);
        UUID last = UUID.randomUUID();
        firstTab.send(withRequestId(map + "/token/add", last), json.readTree(orc));
        assertThat(next(firstAdded).get("requestId").asString()).isEqualTo(last.toString());

        // A request id that is no id: the command is refused.
        StompHeaders bad = new StompHeaders();
        bad.setDestination(map + "/token/add");
        bad.add("request-id", "not an id");
        firstTab.send(bad, json.readTree(orc));
        assertThat(next(firstErrors).get("status").asInt()).isEqualTo(400);
        firstTab.disconnect();
        secondTab.disconnect();
    }

    /** Headers for a command to {@code destination} with the request id whose reply names what it added. */
    private static StompHeaders withRequestId(String destination, UUID requestId) {
        StompHeaders headers = new StompHeaders();
        headers.setDestination(destination);
        headers.add("request-id", requestId.toString());
        return headers;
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
        // (The GM's next event is the change of the rules below: nothing came of the wall.)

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
        HttpResponse<String> snapshot = player.browser.send(HttpRequest.newBuilder(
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

    /**
     * The app sends a pen's line in pieces of up to 1800 points, about 30 KB as one WebSocket message: the server takes
     * a message that large, not only the 16 KB Tomcat would take unless told otherwise.
     */
    @Test
    void aLongLineInOneMessageIsDrawn() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        UUID mapId = gm.firstMapId(sessionId);
        StompSession gmWs = gm.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        StringBuilder points = new StringBuilder();
        for (int i = 0; i < 1800; i++) {
            points.append(i == 0 ? "" : ",").append(1000.25 + i).append(',').append(2000.75 + i);
        }
        String stroke = "{\"color\":\"#000000\",\"width\":3,\"points\":[" + points + "]}";
        assertThat(stroke.length()).isGreaterThan(28 * 1024);

        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/stroke/add", json.readTree(stroke));

        JsonNode added = nextOfType(gmEvents, "STROKE_ADDED");
        assertThat(added.get("stroke").get("points")).hasSize(3600);
        assertThat(gmWs.isConnected()).isTrue();
        gmWs.disconnect();
    }

    @Test
    void fogUpdatesUseTheClientFieldName() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        UUID mapId = gm.firstMapId(sessionId);

        StompSession gmWs = gm.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");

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
        BlockingQueue<JsonNode> bystanderEvents = subscribe(bystanderWs,
                "/topic/session/" + sessionId + "/board/players");

        // The asker requests to follow; the GM is prompted.
        askerWs.send("/app/session/" + sessionId + "/gm-view/request", "");
        assertThat(next(gmEvents).get("type").asString()).isEqualTo("GM_VIEW_REQUEST");

        // The GM shares their view; only the asker receives it.
        gmWs.send("/app/session/" + sessionId + "/gm-view/publish", json.readTree(
                "{\"mapId\":\"" + mapId + "\",\"centerX\":123,\"centerY\":456,\"scale\":1.5}"));
        JsonNode shared = next(askerView);
        assertThat(shared.get("type").asString()).isEqualTo("GM_VIEW");
        assertThat(shared.get("gmView").get("centerX").asDouble()).isEqualTo(123);
        // A ping the GM sends after it reaches the bystander, and the view had come before it if it came at all
        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/ping", json.readTree("{\"x\":1,\"y\":1}"));
        nextOfType(bystanderEvents, "PING");
        assertThat(bystanderView).isEmpty();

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

        String destination = "/app/session/" + sessionId + "/map/" + mapId + "/ping";
        playerWs.send(destination, json.readTree("{\"x\":30,\"y\":40}"));
        playerWs.send(destination, json.readTree("{\"x\":31,\"y\":41}")); // too soon after the other: dropped

        // Inbound messages are handled on a thread pool, so either ping may be the one that gets through.
        JsonNode ping = next(gmEvents);
        assertThat(ping.get("type").asString()).isEqualTo("PING");
        assertThat(ping.get("ping").get("participantId").asString()).isEqualTo(playerId);
        assertThat(ping.get("ping").get("x").asDouble()).isIn(30.0, 31.0);
        assertThat(next(playerEvents).get("type").asString()).isEqualTo("PING");
        // The player's roll after the pings comes next: the other ping was dropped
        playerWs.send("/app/session/" + sessionId + "/roll", json.readTree("{\"notation\":\"d4\",\"hidden\":false}"));
        assertThat(before(gmEvents, "ROLLED")).noneMatch(event -> event.get("type").asString().equals("PING"));

        gmWs.disconnect();
        playerWs.disconnect();
    }

    /** A roll from a sheet answers its roller as any roll does; a hidden roll the GM shows reaches the players. */
    @Test
    void aSheetRollIsAnsweredAndAHiddenRollTheGmShowsReachesThePlayers() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        Client alice = new Client();
        alice.post("/api/sessions/join",
                "{\"joinCode\":\"" + created.get("joinCode").asString() + "\",\"displayName\":\"Alice\"}");
        UUID mapId = gm.firstMapId(sessionId);
        StompSession gmWs = gm.connect();
        StompSession aliceWs = alice.connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + sessionId + "/board/gm");
        BlockingQueue<JsonNode> gmErrors = subscribe(gmWs, "/user/queue/errors");
        BlockingQueue<JsonNode> playerEvents = subscribe(aliceWs, "/topic/session/" + sessionId + "/board/players");

        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/token/add", json.readTree(
                "{\"type\":\"NPC\",\"label\":\"Orc\",\"x\":10,\"y\":10,\"color\":\"#00ff00\"}"));
        String orc = nextOfType(gmEvents, "TOKEN_ADDED").get("token").get("id").asString();
        gmWs.send("/app/session/" + sessionId + "/sheet-roll",
                json.readTree("{\"tokenId\":\"" + orc + "\",\"kind\":\"SKILL\",\"name\":\"Sword\"}"));
        JsonNode refused = next(gmErrors);
        assertThat(refused.get("status").asInt()).isEqualTo(400);
        assertThat(refused.get("message").asString()).contains("no sheet");
        // A test as hard as chosen, with a modifier, reads as a command too (and is refused for the same reason).
        Thread.sleep(300); // past the time between rolls
        gmWs.send("/app/session/" + sessionId + "/sheet-roll", json.readTree("{\"tokenId\":\"" + orc
                + "\",\"kind\":\"SKILL\",\"name\":\"Sword\",\"difficulty\":\"Svår\",\"mod\":-2}"));
        assertThat(next(gmErrors).get("message").asString()).contains("no sheet");

        Thread.sleep(300); // past the time between rolls
        gmWs.send("/app/session/" + sessionId + "/roll", json.readTree("{\"notation\":\"d20\",\"hidden\":true}"));
        JsonNode hidden = nextOfType(gmEvents, "ROLLED").get("roll");
        assertThat(hidden.get("hidden").asBoolean()).isTrue();
        gmWs.send("/app/session/" + sessionId + "/reveal-roll",
                json.readTree("{\"id\":\"" + hidden.get("id").asString() + "\"}"));
        JsonNode shown = nextOfType(playerEvents, "ROLLED").get("roll");
        assertThat(shown.get("id").asString()).isEqualTo(hidden.get("id").asString());
        assertThat(shown.get("hidden").asBoolean()).isFalse();

        gmWs.disconnect();
        aliceWs.disconnect();
    }

    /** What goes to a player privately (here a hidden roll) reaches every tab they have open, not one of them. */
    @Test
    void aPrivateMessageReachesEveryTabOfThePlayer() throws Exception {
        Client gm = new Client();
        JsonNode created = gm.post("/api/sessions", "{\"sessionName\":\"Campaign\",\"displayName\":\"GM\"}");
        UUID sessionId = UUID.fromString(created.get("sessionId").asString());
        Client alice = new Client();
        alice.post("/api/sessions/join",
                "{\"joinCode\":\"" + created.get("joinCode").asString() + "\",\"displayName\":\"Alice\"}");
        StompSession firstTab = alice.connect();
        StompSession secondTab = alice.connect();
        BlockingQueue<JsonNode> firstRolls = subscribe(firstTab, "/user/queue/roll");
        BlockingQueue<JsonNode> secondRolls = subscribe(secondTab, "/user/queue/roll");

        firstTab.send("/app/session/" + sessionId + "/roll", json.readTree("{\"notation\":\"d20\",\"hidden\":true}"));

        assertThat(next(firstRolls).get("roll").get("notation").asString()).isEqualTo("d20");
        assertThat(next(secondRolls).get("roll").get("notation").asString()).isEqualTo("d20");
        firstTab.disconnect();
        secondTab.disconnect();
    }

    @Test
    void aRollReachesEverybodyAHiddenOneOnlyTheGmAndTheRollerAndAFloodOfThemIsRefused() throws Exception {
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
        BlockingQueue<JsonNode> bobErrors = subscribe(bobWs, "/user/queue/errors");

        String destination = "/app/session/" + sessionId + "/roll";
        aliceWs.send(destination, json.readTree("{\"notation\":\"2d6+1\",\"hidden\":false}"));
        JsonNode rolled = next(playerEvents);
        assertThat(rolled.get("type").asString()).isEqualTo("ROLLED");
        assertThat(rolled.get("roll").get("participantId").asString()).isEqualTo(aliceId);
        assertThat(rolled.get("roll").get("results").get(0).get("total").asInt()).isBetween(3, 13);
        assertThat(next(gmEvents).get("roll").get("name").asString()).isEqualTo("Alice");

        // Right after the last one: quick rolls go through
        aliceWs.send(destination, json.readTree("{\"notation\":\"d20\",\"hidden\":true}"));
        assertThat(next(gmEvents).get("roll").get("hidden").asBoolean()).isTrue();
        assertThat(next(aliceRolls).get("roll").get("notation").asString()).isEqualTo("d20");
        // Bob's own hidden roll is the first he is told of: Alice's was not sent to him
        bobWs.send(destination, json.readTree("{\"notation\":\"d4\",\"hidden\":true}"));
        assertThat(next(bobRolls).get("roll").get("notation").asString()).isEqualTo("d4");
        assertThat(next(gmEvents).get("roll").get("notation").asString()).isEqualTo("d4");

        // Thirty rolls at once: what is left of the ten quick ones is made, the rest refused, and none is lost
        int sent = 30;
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < sent; i++) {
            String id = UUID.randomUUID().toString();
            ids.add(id);
            aliceWs.send(destination,
                    json.readTree("{\"notation\":\"d6\",\"hidden\":false,\"id\":\"" + id + "\"}"));
        }
        await().until(() -> gmEvents.size() + aliceErrors.size() == sent);
        assertThat(gmEvents).hasSizeBetween(8, sent - 1)
                .allSatisfy(event -> assertThat(event.get("roll").get("notation").asString()).isEqualTo("d6"));
        assertThat(aliceErrors).allSatisfy(error -> {
            assertThat(error.get("status").asInt()).isEqualTo(429);
            assertThat(error.get("rollRefused").asBoolean()).isTrue();
        });
        // Each is told of by its id, the made ones in the log and the refused ones in the errors
        assertThat(Stream.concat(gmEvents.stream().map(event -> event.get("roll").get("id")),
                aliceErrors.stream().map(error -> error.get("rollId"))).map(JsonNode::asString))
                .containsExactlyInAnyOrderElementsOf(ids);
        // Dice that cannot be read too
        String unreadable = UUID.randomUUID().toString();
        bobWs.send(destination, json.readTree("{\"notation\":\"2x6\",\"hidden\":false,\"id\":\"" + unreadable + "\"}"));
        JsonNode refused = next(bobErrors);
        assertThat(refused.get("status").asInt()).isEqualTo(400);
        assertThat(refused.get("rollId").asString()).isEqualTo(unreadable);
        gmEvents.clear();
        // The players' next roll is one of these: neither hidden roll reached them
        assertThat(next(playerEvents).get("roll").get("notation").asString()).isEqualTo("d6");
        // And the GM's own roll is the GM's next: the refused ones sent nothing
        gmWs.send(destination, json.readTree("{\"notation\":\"d8\",\"hidden\":false}"));
        assertThat(next(gmEvents).get("roll").get("notation").asString()).isEqualTo("d8");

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
        UUID mine = UUID.fromString(mallory.post("/api/sessions",
                "{\"sessionName\":\"Mine\",\"displayName\":\"Mallory\"}").get("sessionId").asString());
        Client victim = new Client();
        UUID victimSession = UUID.fromString(victim.post("/api/sessions",
                "{\"sessionName\":\"Theirs\",\"displayName\":\"GM\"}").get("sessionId").asString());

        UUID victimMap = victim.firstMapId(victimSession);
        StompSession ws = mallory.connect();
        BlockingQueue<JsonNode> events = listen(ws, "/topic/session/" + victimSession + "/board/gm");
        // Handled after the refused one, as the connection's frames are in order: the refusal is behind
        BlockingQueue<JsonNode> own = subscribe(ws, "/topic/session/" + mine + "/board/gm");
        StompSession victimWs = victim.connect();
        BlockingQueue<JsonNode> victimEvents = subscribe(victimWs, "/topic/session/" + victimSession + "/board/gm");
        victimWs.send("/app/session/" + victimSession + "/map/" + victimMap + "/stroke/clear", "");
        assertThat(nextOfType(victimEvents, "STROKES_CLEARED")).isNotNull();

        // What Mallory's own campaign sends after it reaches her, and the victim's would have come before it
        ws.send("/app/session/" + mine + "/map/" + mallory.firstMapId(mine) + "/stroke/clear", "");
        assertThat(nextOfType(own, "STROKES_CLEARED")).isNotNull();
        assertThat(events).isEmpty();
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
        BlockingQueue<JsonNode> spied = listen(playerWs, "/topic/session/" + sessionId + "/board/gm");
        // Handled after the refused one, as the connection's frames are in order: the refusal is behind
        BlockingQueue<JsonNode> playerEvents = subscribe(playerWs, "/topic/session/" + sessionId + "/board/players");
        UUID mapId = gm.firstMapId(sessionId);
        StompSession gmWs = gm.connect();
        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/stroke/clear-players", "");

        // A ping the GM sends after the clearing reaches the player, and the GM topic's clearing had come before it
        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/ping", json.readTree("{\"x\":1,\"y\":1}"));
        assertThat(before(playerEvents, "PING")).extracting(event -> event.get("type").asString())
                .contains("PLAYER_STROKES_CLEARED");
        assertThat(spied).isEmpty();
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
            HttpResponse<Void> response = browser.browser.send(browser.request(path).build(),
                    HttpResponse.BodyHandlers.discarding());
            String policy = response.headers().firstValue("Content-Security-Policy").orElse("");
            assertThat(policy).as(path)
                    .contains("script-src 'self'", "img-src 'self' data: blob:", "frame-ancestors 'none'")
                    .doesNotContain("unsafe-eval");
            // The defaults stay.
            assertThat(response.headers().firstValue("X-Content-Type-Options")).as(path).contains("nosniff");
        }
    }

    /**
     * Every answer, the app's files, the API's and the error pages, says that a page of another site that opens the app
     * gets no handle on it, while the app keeps one on the tabs it opens itself (the help tab's).
     */
    @ParameterizedTest(name = "{0} {1}")
    @CsvSource({
            "GET, /, 404",
            "GET, /telegram-login.html, 404",
            "GET, /api/auth/status, 200",
            "GET, /api/sessions/00000000-0000-0000-0000-000000000000/board, 401",
            "POST, /api/sessions, 403",
    })
    void everyAnswerCarriesTheOpenerPolicy(String method, String path, int status) throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        // Not signed in and with no CSRF token: the API's refusals are Spring Security's own
        HttpRequest request = browser.request(path).method(method, HttpRequest.BodyPublishers.noBody()).build();
        HttpResponse<Void> response = browser.send(request, HttpResponse.BodyHandlers.discarding());
        assertThat(response.statusCode()).isEqualTo(status);
        assertThat(response.headers().allValues("Cross-Origin-Opener-Policy")).containsExactly(
                "same-origin-allow-popups");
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

        // A forged roll "by the GM", sent to the topics instead of to a handler: the broker must not pass it on.
        JsonNode forged = json.readTree("{\"type\":\"ROLLED\",\"roll\":{\"total\":20}}");
        playerWs.send("/topic/session/" + sessionId + "/board/players", forged);
        playerWs.send("/topic/session/" + sessionId + "/board/gm", forged);
        // Handled after the forged ones, as the connection's frames are in order: they are refused by now
        subscribe(playerWs, "/topic/session/" + sessionId + "/board/players");

        // What the GM does next is the next thing on both topics: nothing forged came before it
        gmWs.send("/app/session/" + sessionId + "/map/" + gm.firstMapId(sessionId) + "/stroke/clear-players", "");
        assertThat(next(playersTopic).get("type").asString()).isEqualTo("PLAYER_STROKES_CLEARED");
        assertThat(next(gmEvents).get("type").asString()).isEqualTo("PLAYER_STROKES_CLEARED");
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
    private record Dragging(UUID sessionId, UUID mapId, String tokenId, StompSession gmWs, StompSession playerWs,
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

        gmWs.send("/app/session/" + sessionId + "/map/" + mapId + "/token/add", json.readTree(
                "{\"type\":\"PC\",\"label\":\"Alice\",\"x\":10,\"y\":10,\"color\":\"#ff0000\","
                        + "\"ownerParticipantId\":\"" + playerId + "\"}"));
        String tokenId = nextOfType(gmEvents, "TOKEN_ADDED").get("token").get("id").asString();
        nextOfType(bystanderEvents, "TOKEN_ADDED");
        return new Dragging(sessionId, mapId, tokenId, gmWs, playerWs, gmEvents, bystanderEvents);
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

        String player = logins.get(d.playerWs());
        d.playerWs().disconnect();
        await("the server to see the connection closed").atMost(Duration.ofSeconds(10))
                .until(() -> userRegistry.getUser(player) == null);

        // Up to a ping the GM sends after the connection closed: nothing put right
        d.gmWs().send("/app/session/" + d.sessionId() + "/map/" + d.mapId() + "/ping",
                json.readTree("{\"x\":1,\"y\":1}"));
        assertThat(before(d.bystanderEvents(), "PING")).as("nothing put right")
                .noneMatch(event -> event.get("type").asString().equals("TOKEN_MOVED"));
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

    private static void awaitDisconnected(StompSession session) {
        await("the connection to be closed").atMost(Duration.ofSeconds(5)).pollInterval(Duration.ofMillis(10))
                .until(() -> !session.isConnected());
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

        campaign.player().post("/api/logout", "{}");

        awaitDisconnected(playerWs);
    }

    @Test
    void deletingACampaignCutsEverybodyInItOff() throws Exception {
        Campaign campaign = campaignWithAPlayer();
        StompSession gmWs = campaign.gm().connect();
        StompSession playerWs = campaign.player().connect();
        subscribe(playerWs, "/topic/session/" + campaign.sessionId() + "/board/players");

        HttpResponse<Void> deleted = campaign.gm().browser.send(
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

        BlockingQueue<JsonNode> gmTopic = listen(coGmWs, "/topic/session/" + campaign.sessionId() + "/board/gm");

        awaitDisconnected(coGmWs);
        assertThat(gmTopic).isEmpty();
    }

    @Test
    void aCommandFromAParticipantRemovedMeanwhileIsDropped() throws Exception {
        Campaign campaign = campaignWithAPlayer();
        StompSession gmWs = campaign.gm().connect();
        BlockingQueue<JsonNode> gmEvents = subscribe(gmWs, "/topic/session/" + campaign.sessionId() + "/board/gm");
        StompSession playerWs = campaign.player().connect();
        // Removed without its connection being closed, as a connection opening at that very moment would be missed
        participantRepository.deleteById(UUID.fromString(campaign.playerId()));

        UUID mapId = campaign.gm().firstMapId(campaign.sessionId());
        playerWs.send("/app/session/" + campaign.sessionId() + "/map/" + mapId + "/ping",
                json.readTree("{\"x\":1,\"y\":1}"));

        awaitDisconnected(playerWs);
        // The GM's own ping is the first to reach the GM: the player's reached nobody
        gmWs.send("/app/session/" + campaign.sessionId() + "/map/" + mapId + "/ping",
                json.readTree("{\"x\":2,\"y\":2}"));
        assertThat(nextOfType(gmEvents, "PING").get("ping").get("participantId").asString())
                .as("the ping reached nobody").isEqualTo(campaign.gm().latest);
    }
}
