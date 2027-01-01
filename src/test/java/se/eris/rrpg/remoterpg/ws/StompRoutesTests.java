package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.handler.DestinationPatternsMessageCondition;
import org.springframework.messaging.handler.HandlerMethod;
import org.springframework.messaging.simp.SimpAttributes;
import org.springframework.messaging.simp.SimpAttributesContextHolder;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.simp.SimpMessageMappingInfo;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.annotation.support.SimpAnnotationMethodMessageHandler;
import org.springframework.messaging.simp.broker.DefaultSubscriptionRegistry;
import org.springframework.messaging.simp.broker.SimpleBrokerMessageHandler;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompDecoder;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.simp.user.SimpSession;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.messaging.support.ExecutorChannelInterceptor;
import org.springframework.messaging.support.ExecutorSubscribableChannel;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.servlet.handler.SimpleUrlHandlerMapping;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.PongMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketExtension;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.web.socket.messaging.SessionConnectedEvent;
import org.springframework.web.socket.messaging.StompSubProtocolHandler;
import org.springframework.web.socket.messaging.SubProtocolWebSocketHandler;
import org.springframework.web.socket.server.support.WebSocketHttpRequestHandler;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignInitiative;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.LightService;
import se.eris.rrpg.remoterpg.service.StoredPositions;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.ByteBuffer;
import java.security.Principal;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.QuickWaits.await;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Every STOMP destination of the board's handlers, through the WebSocket endpoint as a tab of the app meets it: each
 * destination still reaches its handler (one lost, or mapped to another method, fails here and not only in the
 * end-to-end tests), a player is refused what only the game master may do, and a connection whose login no longer
 * holds is dropped. The destinations are read from Spring's mapping, so a new handler is covered at once, and listed
 * here, so one that goes missing fails.
 * <p>
 * A tab here is a {@link WebSocketSession} of the test's own, handed to the endpoint's handler (with the decorators
 * {@code WebSocketConfig} adds, such as {@link ParticipantSockets}) as the servlet container hands it a socket once the
 * handshake is done: with the campaign login the handshake's request carried, as {@code CampaignLoginFilter} makes
 * it. It speaks STOMP frames as text, so every frame goes through the STOMP handler, the inbound channel's
 * interceptors ({@link InboundGuard}, {@link CampaignOrderInterceptor}), the broker and Spring's handler methods; what
 * the server sends back is read from the tab. No socket is opened, and nothing is waited for longer than its answer.
 */
@Tag(TestTags.SLOW)
@ApplicationTest
class StompRoutesTests {

    /** What a game master's command answers when it reached its handler: an event on the GM topic, or an error. */
    private record Answer(String event, String error) {
    }

    private static Answer event(String type) {
        return new Answer(type, null);
    }

    private static Answer error(String message) {
        return new Answer(null, message);
    }

    /**
     * A command to a destination, as Spring maps it ({@code {sessionId}}, {@code {mapId}} and {@code {participantId}}
     * are the campaign, its first map and a player), with its JSON payload (null for none) and what it answers a game
     * master. The payload names what it is about in braces ({@code {token}}, {@code {note}}, ..., see
     * {@link Board#make}), which the game master makes before the command, and {@code {new}} for a new id; what it
     * {@code needs} is made too, though the payload does not name it.
     */
    private record Command(String destination, String payload, Answer answer, List<String> needs) {

        Command(String destination, String payload, Answer answer) {
            this(destination, payload, answer, List.of());
        }

        Command needing(String... things) {
            return new Command(destination, payload, answer, List.of(things));
        }
    }

    private static final String APP = "/app/session/{sessionId}";
    private static final String MAP = APP + "/map/{mapId}";

    /** Every destination of the board's handlers, with a command to it. */
    private static final List<Command> COMMANDS = List.of(
            new Command(MAP + "/token/add", "{\"type\":\"NPC\",\"label\":\"Orc\",\"x\":105,\"y\":105,"
                    + "\"color\":\"#aa0000\"}", event("TOKEN_ADDED")),
            new Command(MAP + "/token/copy", "{\"tokenIds\":[\"{otherMapsToken}\"],\"x\":305,\"y\":305}",
                    event("TOKEN_ADDED")),
            new Command(MAP + "/token/move", "{\"tokenId\":\"{token}\",\"x\":205,\"y\":205,\"done\":true}",
                    event("TOKEN_MOVED")),
            new Command(MAP + "/token/assign", "{\"tokenId\":\"{pc}\",\"ownerParticipantId\":\"{participantId}\"}",
                    event("TOKEN_UPDATED")),
            new Command(MAP + "/token/update", "{\"tokenId\":\"{token}\",\"label\":\"Big orc\",\"color\":\"#00aa00\"}",
                    event("TOKEN_UPDATED")),
            new Command(MAP + "/token/remove", "{\"tokenId\":\"{token}\"}", event("TOKEN_REMOVED")),
            new Command(MAP + "/token/reveal", "{\"tokenId\":\"{token}\",\"revealed\":true}", event("TOKEN_UPDATED")),
            new Command(MAP + "/token/vision", "{\"tokenId\":\"{token}\",\"visionRadius\":5}", event("TOKEN_UPDATED")),
            new Command(MAP + "/token/light", "{\"tokenId\":\"{token}\",\"light\":{\"range\":3,\"color\":\"#ffffff\","
                    + "\"intensity\":1,\"shadows\":true,\"lit\":true}}", event("TOKEN_UPDATED")),
            new Command(MAP + "/token/elevation", "{\"tokenId\":\"{token}\",\"elevation\":4}",
                    event("TOKEN_UPDATED")),
            new Command(MAP + "/token/acted", "{\"tokenId\":\"{token}\",\"acted\":true}", event("TOKEN_UPDATED"))
                    .needing("turns"),
            new Command(MAP + "/token/state", "{\"tokenId\":\"{token}\",\"stateId\":\"{state}\",\"on\":true}",
                    event("TOKEN_UPDATED")).needing("states"),
            new Command(APP + "/settings", "{\"playersDraw\":true}", event("SETTINGS_CHANGED")),
            new Command(MAP + "/light", "{\"dark\":true,\"ambientLight\":\"#000000\",\"bakedLighting\":false}",
                    event("MAP_UPDATED")),
            new Command(MAP + "/fog/recalculate", null, event("FOG_UPDATED")).needing("fog"),
            new Command(MAP + "/fog/reset", null, event("FOG_UPDATED")).needing("fog"),

            new Command(MAP + "/note/add", "{\"id\":\"{new}\",\"title\":\"Trap\",\"x\":20,\"y\":20}",
                    event("NOTE_ADDED")),
            new Command(MAP + "/note/move", "{\"noteId\":\"{note}\",\"x\":30,\"y\":30,\"done\":true}",
                    event("NOTE_MOVED")),
            new Command(MAP + "/note/update", "{\"noteId\":\"{note}\",\"title\":\"Pit\",\"playerText\":\"A pit\","
                    + "\"gmText\":\"Ten feet\",\"revealed\":true}", event("NOTE_UPDATED")),
            new Command(MAP + "/note/remove", "{\"noteId\":\"{note}\"}", event("NOTE_REMOVED")),

            new Command(APP + "/handout/add", "{\"id\":\"{new}\",\"title\":\"Letter\"}",
                    event("HANDOUT_UPDATED")),
            new Command(APP + "/handout/update", "{\"handoutId\":\"{handout}\",\"title\":\"Letter\","
                    + "\"playerText\":\"Dear Sir\",\"gmText\":\"Forged\",\"revealed\":true,\"toAll\":true,"
                    + "\"players\":[]}", event("HANDOUT_UPDATED")),
            new Command(APP + "/handout/open", "{\"handoutId\":\"{handout}\"}", event("HANDOUT_OPENED")),
            new Command(APP + "/handout/remove", "{\"handoutId\":\"{handout}\"}", event("HANDOUT_REMOVED")),

            new Command(APP + "/clock/add", "{\"id\":\"{new}\",\"name\":\"Guards alerted\",\"segments\":6,"
                    + "\"kind\":\"DANGER\",\"shown\":true}", event("CLOCK_UPDATED")),
            new Command(APP + "/clock/update", "{\"clockId\":\"{clock}\",\"pinned\":true}",
                    event("CLOCK_UPDATED")),
            new Command(APP + "/clock/remove", "{\"clockId\":\"{clock}\"}", event("CLOCK_REMOVED")),

            new Command(MAP + "/object/add", "{\"name\":\"Crate\",\"x\":250,\"y\":250,\"width\":50,\"height\":50,"
                    + "\"round\":false,\"color\":\"#885522\"}", event("OBJECT_ADDED")),
            new Command(MAP + "/object/move", "{\"objectId\":\"{object}\",\"x\":260,\"y\":260,\"rotation\":0,"
                    + "\"done\":true}", event("OBJECT_MOVED")),
            new Command(MAP + "/object/update", "{\"objectId\":\"{object}\",\"name\":\"Barrel\",\"width\":40,"
                    + "\"height\":40,\"playersCanMove\":true,\"revealed\":true,\"blocksVision\":false,\"round\":true,"
                    + "\"color\":\"#884400\"}",
                    event("OBJECT_UPDATED")),
            new Command(MAP + "/object/duplicate", "{\"objectId\":\"{object}\",\"copyId\":\"{new}\"}",
                    event("OBJECT_ADDED")),
            new Command(MAP + "/object/reorder", "{\"objectIds\":[\"{object}\",\"{object2}\"]}",
                    event("OBJECT_UPDATED")),
            new Command(MAP + "/object/remove", "{\"objectId\":\"{object}\"}", event("OBJECT_REMOVED")),
            new Command(MAP + "/stairs/make", "{\"foot\":{\"objectId\":\"{new}\",\"x\":35,\"y\":35},"
                    + "\"top\":{\"objectId\":\"{object}\"},\"tag\":\"Z\"}", event("OBJECT_ADDED")),
            new Command(MAP + "/stairs/take", "{\"tokenId\":\"{token}\",\"objectId\":\"{object}\",\"way\":\"UP\"}",
                    error("These stairs do not go up.")),

            new Command(MAP + "/floor/add", floor("{new}"), event("FLOOR_ADDED")),
            new Command(MAP + "/floor/update", floor("{floor}"), event("FLOOR_UPDATED")),
            new Command(MAP + "/floor/reorder", "{\"floorIds\":[\"{floor}\",\"{floor2}\"]}", event("FLOOR_UPDATED")),
            new Command(MAP + "/floor/remove", "{\"floorId\":\"{floor}\"}", event("FLOOR_REMOVED")),

            new Command(MAP + "/wall/add", "{\"x1\":0,\"y1\":500,\"x2\":200,\"y2\":500,\"kind\":\"WALL\","
                    + "\"id\":\"{new}\"}", event("WALL_ADDED")),
            new Command(MAP + "/wall/add-many", "{\"segments\":[{\"x1\":0,\"y1\":550,\"x2\":200,\"y2\":550}],"
                    + "\"kind\":\"WALL\"}", event("WALL_ADDED")),
            new Command(MAP + "/wall/toggle", "{\"wallId\":\"{door}\"}", event("WALL_UPDATED")),
            new Command(MAP + "/wall/reveal", "{\"wallId\":\"{secretDoor}\"}", event("WALL_UPDATED")),
            new Command(MAP + "/wall/hide", "{\"wallId\":\"{foundSecretDoor}\"}", event("WALL_UPDATED")),
            new Command(MAP + "/wall/erase-piece", "{\"wallId\":\"{wall}\",\"x\":100,\"y\":300}",
                    event("WALL_REMOVED")),
            new Command(MAP + "/wall/erase-parts", "{\"parts\":[{\"wallId\":\"{wall}\","
                    + "\"spans\":[{\"from\":0.25,\"to\":0.5}]}]}", event("WALL_REMOVED")),
            new Command(MAP + "/wall/style", "{\"wallIds\":[\"{wall}\"],\"thickness\":\"THICK\"}",
                    event("WALL_UPDATED")),
            new Command(MAP + "/wall/move", "{\"wallIds\":[\"{wall}\"],\"dx\":0,\"dy\":0}",
                    event("WALL_UPDATED")),
            new Command(MAP + "/wall/place", "{\"walls\":[{\"id\":\"{wall}\",\"x1\":0,\"y1\":300,"
                    + "\"x2\":200,\"y2\":300}]}", event("WALL_UPDATED")),
            new Command(MAP + "/wall/remove", "{\"wallId\":\"{wall}\"}", event("WALL_REMOVED")),

            new Command(MAP + "/stroke/add", "{\"color\":\"#000000\",\"width\":2,\"points\":[0,0,100,100],"
                    + "\"id\":\"{new}\"}", event("STROKE_ADDED")),
            new Command(MAP + "/stroke/style", "{\"strokeIds\":[\"{stroke}\"],\"width\":6}",
                    event("STROKE_UPDATED")),
            new Command(MAP + "/stroke/move", "{\"strokeIds\":[\"{stroke}\"],\"dx\":0,\"dy\":0}",
                    event("STROKE_UPDATED")),
            new Command(MAP + "/stroke/place", "{\"strokes\":[{\"id\":\"{stroke}\",\"points\":[0,0,100,100]}]}",
                    event("STROKE_UPDATED")),
            new Command(MAP + "/stroke/erase", "{\"strokeId\":\"{stroke}\"}", event("STROKE_ERASED")),
            new Command(MAP + "/stroke/erase-along", "{\"path\":[50,0,50,100],\"radius\":5}",
                    event("STROKE_SPLIT")).needing("stroke"),
            new Command(MAP + "/stroke/clear", null, event("STROKES_CLEARED")),
            new Command(MAP + "/stroke/clear-players", null, event("PLAYER_STROKES_CLEARED")),
            new Command(MAP + "/stroke/clear-mine", null, event("STROKE_ERASED")).needing("stroke"),
            new Command(APP + "/undo/restore", "{\"undoId\":\"{undo}\"}", event("NOTE_ADDED")),

            new Command(APP + "/maps/add", "{\"name\":\"Cellar\"}", event("MAP_ADDED")),
            new Command(APP + "/maps/reorder", "{\"mapIds\":[\"{map2}\",\"{mapId}\"]}", event("MAP_UPDATED")),
            new Command(MAP + "/rename", "{\"name\":\"Hall\"}", event("MAP_UPDATED")),
            new Command(MAP + "/reveal", "{\"revealed\":false}", event("MAP_UPDATED")),
            new Command(MAP + "/grid", "{\"visible\":false}", event("MAP_UPDATED")),
            new Command(MAP + "/hatching", "{\"on\":true}", event("MAP_UPDATED")),
            new Command(MAP + "/hatching-color", "{\"color\":\"#000000\"}", event("MAP_UPDATED")),
            new Command(MAP + "/grid-color", "{\"color\":\"#123456\"}", event("MAP_UPDATED")),
            new Command(MAP + "/scale", "{\"scale\":{\"size\":1,\"unit\":\"km\"}}", event("MAP_UPDATED")),
            new Command(MAP + "/token-snap", "{\"tokenSnap\":\"GRID\"}", event("MAP_UPDATED")),
            new Command(MAP + "/walls-stop-tokens", "{\"wallsStopTokens\":false}", event("MAP_UPDATED")),
            new Command(MAP + "/elevation-limits", "{\"highestAbove\":4,\"deepestBelow\":2}", event("MAP_UPDATED")),
            new Command(MAP + "/grid-shape", "{\"gridShape\":\"HEX_FLAT\"}", event("MAP_UPDATED")),
            new Command(MAP + "/background-color", "{\"color\":\"#654321\"}", event("MAP_UPDATED")),
            new Command(MAP + "/default-vision", "{\"visionRadius\":4}", event("MAP_UPDATED")),
            new Command(MAP + "/placement-areas", "{\"pcArea\":{\"x\":0,\"y\":0,\"width\":100,\"height\":100}}",
                    event("MAP_UPDATED")),
            new Command(MAP + "/turns", "{\"enabled\":true}", event("MAP_UPDATED")),
            new Command(MAP + "/turn/next", null, event("MAP_UPDATED")).needing("turns"),
            new Command(MAP + "/turn/set", "{\"turn\":3}", event("MAP_UPDATED")).needing("turns"),
            new Command(MAP + "/states", "{\"enabled\":true}", event("MAP_UPDATED")),
            new Command(MAP + "/image-scale", "{\"scale\":2}", event("MAP_UPDATED")),
            new Command(MAP + "/image-offset", "{\"x\":10,\"y\":10}", event("MAP_UPDATED")),
            new Command(MAP + "/grid-opacity", "{\"opacity\":0.5}", event("MAP_UPDATED")),
            new Command(MAP + "/size", "{\"left\":0,\"top\":0,\"right\":1,\"bottom\":1}", event("MAP_UPDATED")),
            new Command(MAP + "/fit-to-picture", null, error("The map has no picture")),
            new Command(MAP + "/fog-settings", "{\"fogEnabled\":false,\"autoRecalculateFog\":false}",
                    event("MAP_UPDATED")),
            new Command(MAP + "/remove", null, error("A campaign needs at least one map")),

            new Command(MAP + "/combat/start", "{\"entries\":[{\"tokenIds\":[\"{token}\"]}]}",
                    event("COMBAT_UPDATED")).needing("initiative"),
            new Command(MAP + "/combat/end", null, event("COMBAT_UPDATED")).needing("fight"),
            new Command(MAP + "/combat/roll", "{\"entryIds\":[\"{entry}\"]}", event("COMBAT_UPDATED")),
            new Command(MAP + "/combat/value", "{\"entryId\":\"{entry}\",\"value\":12}",
                    event("COMBAT_UPDATED")),
            new Command(MAP + "/combat/begin", null, error("The round has started already")).needing("fight"),
            new Command(MAP + "/combat/next", "{}", event("COMBAT_UPDATED")).needing("fight"),
            new Command(MAP + "/combat/previous", null, error("This is the round's first turn")).needing("fight"),
            new Command(MAP + "/combat/new-round", null, event("COMBAT_UPDATED")).needing("fight"),
            new Command(MAP + "/combat/move", "{\"entryId\":\"{entry}\",\"before\":null}",
                    event("COMBAT_UPDATED")),
            new Command(MAP + "/combat/hold", "{}", event("COMBAT_UPDATED")).needing("fight"),
            new Command(MAP + "/combat/act-now", "{\"entryId\":\"{entry}\",\"after\":false}",
                    event("COMBAT_UPDATED")),
            new Command(MAP + "/combat/add", "{\"entries\":[{\"tokenIds\":[],\"label\":\"Trap\",\"value\":3}]}",
                    event("COMBAT_UPDATED")).needing("fight"),
            new Command(MAP + "/combat/remove", "{\"entryId\":\"{entry}\"}", event("COMBAT_UPDATED")),
            new Command(MAP + "/combat/group", "{\"entryIds\":[\"{entry}\",\"{lair}\"]}",
                    error("A free entry cannot be grouped")),
            new Command(MAP + "/combat/split", "{\"entryId\":\"{entry}\",\"tokenIds\":[\"{token}\"]}",
                    error("An entry keeps at least one of its PCs/NPCs")),
            new Command(MAP + "/combat/swap", "{\"entryId\":null,\"with\":\"{entry}\"}",
                    error("The rules do not let an entry wait")).needing("fight"),
            new Command(MAP + "/combat/card", "{\"entryId\":\"{entry}\",\"card\":1}",
                    error("The values are not drawn from cards in this campaign")),
            new Command(MAP + "/combat/keep-card", "{\"entryId\":\"{entry}\",\"keep\":true}",
                    error("The rules do not let a card be kept for the next round")),

            new Command(APP + "/ping", null, event("PARTICIPANT_CONNECTED")),
            new Command(APP + "/away", "{\"away\":true}", event("SIGNALS_CHANGED")),
            new Command(APP + "/hand", "{\"up\":true}", event("SIGNALS_CHANGED")),
            new Command(APP + "/hand/lower", "{\"participantId\":null}", event("SIGNALS_CHANGED")).needing("hand"),
            new Command(APP + "/safety", "{\"kind\":\"SKIP\"}", event("SAFETY_CARD")),
            new Command(APP + "/safety/got", "{\"id\":\"{card}\"}", event("SAFETY_CARD_DONE")),
            new Command(APP + "/participant/{participantId}/remove", null, event("PARTICIPANT_REMOVED")),
            new Command(APP + "/participant/{participantId}/role", "{\"role\":\"GM\"}",
                    event("PARTICIPANT_UPDATED")),
            new Command(APP + "/participant/{participantId}/offer", null,
                    error("The campaign can only be offered to another game master who has an account")),
            new Command(APP + "/offer/withdraw", null, error("The campaign is offered to nobody now")),
            new Command(MAP + "/ping", "{\"x\":10,\"y\":10}", event("PING")),
            new Command(MAP + "/travel/paint", "{\"hexes\":[0],\"terrain\":\"BA==\"}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/explore", "{\"hexes\":[0],\"explored\":true}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/party", "{\"hex\":0}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/party-look", "{\"name\":\"Us\"}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/party/add", "{\"id\":\"{new}\",\"name\":\"Scouts\"}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/party/remove", "{\"partyId\":\"{new}\"}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/party/member", "{\"characterIds\":[\"{new}\"]}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/party/people/add", "{\"token\":{\"type\":\"NPC\",\"label\":\"Orc\",\"x\":0,"
                    + "\"y\":0,\"color\":\"#aa0000\"}}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/party/people/bring", "{\"tokenIds\":[\"{new}\"]}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/party/hidden", "{\"partyId\":\"{new}\",\"hidden\":true}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/party/behind", "{\"behind\":0}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/picture", "{\"imageId\":null,\"scale\":1,\"x\":0,\"y\":0}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/rules", "{\"exploredAround\":2}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/site", "{\"id\":\"{new}\",\"hex\":0,\"type\":\"CAVE\",\"hidden\":true}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/site/add", "{\"id\":\"{new}\",\"hex\":0,\"type\":\"CAVE\",\"hidden\":true}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/site/move", "{\"siteId\":\"{new}\",\"hex\":1,\"place\":2,\"unhide\":false}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/site/hidden", "{\"siteId\":\"{new}\",\"hidden\":true}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/site/remove", "{\"siteId\":\"{new}\"}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/suggest", "{\"hexes\":[1],\"way\":\"FOOT\"}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/travel/dismiss", "{\"participantId\":null}",
                    error("That can only be done on a travel map")),
            new Command(MAP + "/measure", "{\"fromX\":35,\"fromY\":35,\"toX\":175,\"toY\":35}",
                    event("MEASURED")),
            new Command(MAP + "/template", "{\"shape\":\"CONE\",\"originX\":35,\"originY\":35,\"towardX\":175,"
                    + "\"towardY\":35,\"size\":3,\"ended\":true}", event("TEMPLATE_PLACED")),
            new Command(MAP + "/template/clear", "{\"participantId\":\"{participantId}\",\"shown\":true}",
                    event("TEMPLATE_PLACED")),
            new Command(APP + "/roll", "{\"notation\":\"1d6\",\"hidden\":false}", event("ROLLED")),
            new Command(APP + "/sheet-roll", "{\"tokenId\":\"{token}\",\"kind\":\"SKILL\",\"name\":\"Sword\"}",
                    error("The character has no sheet")),
            new Command(APP + "/reveal-roll", "{\"id\":\"{new}\"}", error("Roll not found")),
            new Command(APP + "/gm-view/request", null, event("GM_VIEW_REQUEST")),
            new Command(APP + "/gm-view/publish", "{\"mapId\":\"{mapId}\",\"centerX\":10,\"centerY\":20,"
                    + "\"scale\":1}", event("GM_VIEW")).needing("asked"));

    /**
     * The commands only a game master may send: each refuses a player with {@link #GM_ONLY_REFUSAL}, but sharing the
     * GM's view, which says so in its own words.
     */
    private static final Set<String> GM_ONLY = Set.of(
            "token/copy", "token/assign", "token/reveal", "token/vision", "settings", "light", "fog/recalculate",
            "fog/reset", "note/add", "note/move", "note/update", "note/remove", "handout/add", "handout/update",
            "handout/open", "handout/remove", "clock/add", "clock/update", "clock/remove", "object/add", "object/update",
            "object/duplicate", "object/reorder", "object/remove", "stairs/make", "floor/add", "floor/update", "floor/reorder",
            "floor/remove", "wall/add", "wall/add-many", "wall/toggle", "wall/reveal", "wall/hide", "wall/erase-piece",
            "wall/erase-parts", "wall/style", "wall/move", "wall/place", "wall/remove", "stroke/clear", "maps/add", "maps/reorder", "rename", "reveal", "grid", "hatching", "hatching-color",
            "grid-color", "scale", "token-snap", "walls-stop-tokens", "elevation-limits", "grid-shape", "background-color", "default-vision", "placement-areas", "turns", "turn/next", "turn/set",
            "states", "image-scale", "image-offset", "grid-opacity", "size", "fit-to-picture", "fog-settings", "remove",
            "participant/{participantId}/remove", "participant/{participantId}/role",
            "participant/{participantId}/offer", "offer/withdraw", "gm-view/publish", "reveal-roll", "combat/start", "combat/end", "combat/begin",
            "combat/previous", "combat/new-round", "combat/move", "combat/add", "combat/remove", "combat/group",
            "combat/split", "combat/card", "template/clear", "safety/got", "travel/paint", "travel/explore", "travel/party",
            "travel/party-look", "travel/party/add", "travel/party/remove", "travel/party/member",
            "travel/party/people/add", "travel/party/people/bring",
            "travel/party/hidden", "travel/party/behind", "travel/picture", "travel/rules", "travel/site",
            "travel/site/add", "travel/site/move",
            "travel/site/hidden", "travel/site/remove");

    private static final String GM_ONLY_REFUSAL = "Only the game master can do that";

    /** A floor's payload, with a texture of the campaign. */
    private static String floor(String id) {
        return "{\"id\":\"" + id + "\",\"name\":\"Stone\",\"points\":[0,0,200,0,200,200,0,200],"
                + "\"imageId\":\"{texture}\",\"tileSquares\":1,\"rotation\":0,\"offsetX\":0,\"offsetY\":0,"
                + "\"softEdge\":0,\"opacity\":1}";
    }

    private static final Pattern PLACEHOLDER = Pattern.compile("\\{(\\w+)}");
    private static final Duration WAIT = Duration.ofSeconds(10);

    @Autowired
    @Qualifier("simpAnnotationMethodMessageHandler")
    SimpAnnotationMethodMessageHandler handlers;
    @Autowired
    @Qualifier("stompWebSocketHandlerMapping")
    HandlerMapping endpoints;
    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    FogService fog;
    @Autowired
    LightService lights;
    @Autowired
    UnfinishedDrags unfinished;
    @Autowired
    ImageService images;
    @Autowired
    @Qualifier("clientInboundChannel")
    ExecutorSubscribableChannel inbound;
    @Autowired
    CampaignOrder order;
    @Autowired
    ParticipantSockets sockets;
    @Autowired
    InboundGuard guard;
    @Autowired
    WaitingFrames waitingFrames;
    @Autowired
    CampaignOrderInterceptor campaignOrder;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    @Qualifier("userDestinationMessageHandler")
    MessageHandler userDestinations;
    @Autowired
    @Qualifier("simpleBrokerMessageHandler")
    SimpleBrokerMessageHandler broker;
    @Autowired
    SimpUserRegistry userRegistry;

    private final ObjectMapper json = new ObjectMapper();
    /** The tabs opened in a test, closed after it. */
    private final List<Tab> tabs = new ArrayList<>();

    @AfterEach
    void closeTheTabs_andLetTheBackgroundWorkEnd() {
        tabs.forEach(Tab::closeNormally);
        await().atMost(WAIT).until(fog::recalculationsDone);
        await().atMost(WAIT).until(lights::updatesDone);
        // Only this test's own: a connection of an earlier test class may still be closing. A closed one's drags are put
        // right on a thread of their own.
        await().alias("no drags left under way").atMost(WAIT)
                .until(() -> tabs.stream().allMatch(tab -> unfinished.from(tab.getId()).isEmpty()));
    }

    /** The destinations of the board's handlers, from Spring's mapping, as a client sends to them. */
    private List<String> destinations() {
        return handlers.getHandlerMethods().keySet().stream()
                .flatMap(info -> info.getDestinationConditions().getPatterns().stream())
                .map(pattern -> "/app" + pattern)
                .sorted()
                .toList();
    }

    /**
     * The guard looks at each command on the thread that hands it to the broker and the handler methods, before and
     * after they handle it: only there does it see a connection that disconnected while its CONNECT was on its way, and
     * end it again in the broker. So it is among the channel's executor interceptors, after the count of what waits and
     * before the wait for the campaign's turn.
     */
    @Test
    void theGuardSeesEveryCommandWhereItIsHandled() {
        // The channel runs each ExecutorChannelInterceptor among its interceptors on the handling thread
        assertThat(inbound.getInterceptors()).containsSubsequence(waitingFrames, guard, campaignOrder);
        assertThat(guard).isInstanceOf(ExecutorChannelInterceptor.class);
    }

    @Test
    void everyDestinationIsKnown_noneLost() {
        assertThat(destinations()).containsExactlyInAnyOrderElementsOf(COMMANDS.stream()
                .map(Command::destination).toList());
        assertThat(COMMANDS).hasSize(144);
        assertThat(GM_ONLY).allSatisfy(command -> assertThat(COMMANDS).map(StompRoutesTests::shortName)
                .contains(command));
    }

    /**
     * As the game master of a new campaign, with what the command is about made first: each destination is handled by
     * its own handler method alone, and a command to it answers what that handler does.
     */
    @TestFactory
    Stream<DynamicTest> everyDestinationReachesItsHandler() {
        return COMMANDS.stream().map(command -> DynamicTest.dynamicTest(command.destination(), () -> {
            assertThat(handlersOf(command.destination())).as("handler methods").hasSize(1);
            Board board = new Board();
            Tab gm = board.gm;
            board.prepare(command);

            gm.send(board.render(command.destination()), board.render(command.payload()));
            List<Frame> answer = gm.sync();

            if (command.answer().error() != null) {
                assertThat(answer).filteredOn(Frame::isError).map(Frame::errorMessage).as(command.destination())
                        .containsExactly(command.answer().error());
            } else {
                assertThat(answer).filteredOn(Frame::isError).map(Frame::errorMessage).as(command.destination())
                        .isEmpty();
                assertThat(answer).map(Frame::eventType).as(command.destination())
                        .contains(command.answer().event());
            }
        }));
    }

    /**
     * A player of the campaign, on its first map, sending each command about things that are not there: those only the
     * game master may send are refused for that, the others are not.
     */
    @TestFactory
    Stream<DynamicTest> aPlayerIsRefusedWhatOnlyTheGameMasterMaySend() {
        Board board = new Board();
        Tab player = board.player();
        return COMMANDS.stream().map(command -> DynamicTest.dynamicTest(command.destination(), () -> {
            player.send(board.renderUnmade(command.destination()), board.renderUnmade(command.payload()));
            List<String> errors = player.sync().stream().filter(Frame::isError).map(Frame::errorMessage).toList();

            String name = shortName(command);
            if (name.equals("gm-view/publish")) {
                assertThat(errors).containsExactly("Only the game master can share their view");
            } else if (GM_ONLY.contains(name)) {
                assertThat(errors).as(name).containsExactly(GM_ONLY_REFUSAL);
            } else {
                assertThat(errors).as(name).doesNotContain(GM_ONLY_REFUSAL);
            }
        }));
    }

    /**
     * A command for another campaign, from a game master of one: the guard refuses it before any handler, so it changes
     * nothing there, and the sender is not told (the frame is dropped where the connection's commands are queued).
     */
    @Test
    void aCommandForAnotherCampaignIsRefused_beforeAnyHandler() {
        Board mine = new Board();
        Board theirs = new Board();

        mine.gm.send(theirs.mapCommand("rename"), "{\"name\":\"Taken\"}");

        assertThat(mine.gm.sync()).isEmpty();
        assertThat(theirs.gm.sync()).isEmpty();
        assertThat(theirs.snapshot().maps().getFirst().name()).isEqualTo("Map 1");
        assertThat(mine.gm.isOpen()).isTrue();
    }

    /**
     * What the guard refuses is dropped quietly: no error with a stack trace is logged for it, so a client sending
     * refused frames over and over cannot fill the server's log. Sending straight to a topic, a command for another
     * campaign, a subscription to another campaign's topic, a subscription without an id or with a blank destination, an
     * unsubscription, and commands of STOMP the app does not use.
     */
    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void whatTheGuardRefusesIsDroppedWithoutLoggingAnError(CapturedOutput output) {
        Board mine = new Board();
        Board theirs = new Board();

        mine.gm.send(BoardEventPublisher.playersTopic(mine.campaign), "{\"type\":\"PING\"}");
        mine.gm.send(theirs.mapCommand("rename"), "{\"name\":\"Taken\"}");
        mine.gm.subscribe(BoardEventPublisher.gmTopic(theirs.campaign));
        mine.gm.frame("SUBSCRIBE\ndestination:/user/queue/roll\n\n");
        mine.gm.frame("SUBSCRIBE\nid:blank\ndestination:\n\n");
        mine.gm.frame("UNSUBSCRIBE\n\n");
        mine.gm.frame("MESSAGE\ndestination:" + BoardEventPublisher.gmTopic(mine.campaign) + "\n\n");
        mine.gm.frame("ACK\nid:a-1\n\n");
        mine.gm.frame("BEGIN\ntransaction:t-1\n\n");

        assertThat(mine.gm.sync()).isEmpty();
        assertThat(mine.gm.isOpen()).isTrue();
        assertThat(output.getAll()).doesNotContain("Failed to send message").doesNotContain("MessagingException")
                .doesNotContain("not allowed").doesNotContain("No subscriptionId").doesNotContain("ERROR");
    }

    /**
     * The server keeps the subscriptions it allows and no others: Spring's registry of users keeps the connection's
     * session, for sending to the user, and none of its subscriptions.
     */
    @Test
    void theRegistryOfUsersKeepsTheConnectionAndNoneOfItsSubscriptions() {
        Board board = new Board();
        ParticipantPrincipal pat = board.join("Pat");
        Tab tab = new Tab(login(pat));
        tab.connect();
        tab.subscribe("/user/queue/errors");
        String padding = "x".repeat(500);
        StringBuilder frames = new StringBuilder();
        for (int id = 0; id < 50; id++) {
            frames.append("SUBSCRIBE\nid:other-").append(id).append("\ndestination:/topic/other-").append(padding)
                    .append("\n\n\0");
        }
        tab.frame(frames.substring(0, frames.length() - 1));

        assertThat(tab.sync()).isEmpty();
        assertThat(guard.keepsSubscriptionsOf(tab.getId())).isTrue();
        SimpSession session = userRegistry.getUser(pat.participantId().toString()).getSession(tab.getId());
        assertThat(session).isNotNull();
        assertThat(session.getSubscriptions()).isEmpty();
    }

    /**
     * A player the game master removes: their open connection is closed as removed, once everybody was told, and one
     * they open with the login they had (as one opened at that moment could) is closed as it opens, before any of its
     * frames is handled.
     */
    @Test
    void aRemovedPlayersConnectionsAreClosed_andANewOneAsItOpens() {
        Board board = new Board();
        ParticipantPrincipal pat = board.join("Pat");
        Tab player = board.connect(pat);

        board.gm.command(board.command("participant/" + pat.participantId() + "/remove"), null,
                "PARTICIPANT_REMOVED");

        assertThat(player.closeStatus()).isEqualTo(ParticipantSockets.REMOVED);
        Tab late = new Tab(login(pat));
        assertThat(late.closeStatus()).isEqualTo(ParticipantSockets.REMOVED);
        late.send(board.command("roll"), "{\"notation\":\"1d6\",\"hidden\":false}");
        assertThat(board.gm.sync()).map(Frame::eventType).doesNotContain("ROLLED");
    }

    /**
     * Commands that wait for the campaign's turn while their senders are removed, or made a player from a game master:
     * neither is carried out once the turn is free, and the campaign goes on. Nor do those behind them wait on for ever,
     * or the connections stayed counted.
     */
    @Test
    void aCommandWaitingWhileItsSenderIsRemovedOrDemotedIsDropped() {
        Board board = new Board();
        ParticipantPrincipal pat = board.join("Pat");
        Tab player = board.connect(pat);
        ParticipantPrincipal kim = board.join("Kim");
        members.setRole(board.gmLogin, null, board.campaign, kim.participantId(), Role.GM);
        Tab coGm = board.connect(new ParticipantPrincipal(kim.participantId(), board.campaign, Role.GM));
        player.sync();
        coGm.sync();
        board.gm.sync();
        String name = board.snapshot().maps().getFirst().name();
        WaitingFrames.Connection playersWaiting = player.waiting();
        WaitingFrames.Connection coGmsWaiting = coGm.waiting();

        order.lock(board.campaign);
        try {
            player.send(board.command("roll"), "{\"notation\":\"1d6\",\"hidden\":false}");
            player.send(board.command("roll"), "{\"notation\":\"1d6\",\"hidden\":false}");
            coGm.send(board.mapCommand("rename"), "{\"name\":\"Never renamed\"}");
            coGm.send(board.mapCommand("rename"), "{\"name\":\"Nor to this\"}");
            members.removeParticipant(board.gmLogin, null, board.campaign, pat.participantId());
            sockets.close(pat.participantId());
            members.setRole(board.gmLogin, null, board.campaign, kim.participantId(), Role.PLAYER);
            sockets.close(kim.participantId(), ParticipantSockets.ROLE_CHANGED);
            assertThat(playersWaiting.waiting()).as("the roll waits").isPositive();
            assertThat(coGmsWaiting.waiting()).as("the rename waits").isPositive();
        } finally {
            order.unlock(board.campaign);
        }

        await().atMost(WAIT).until(() -> playersWaiting.waiting() == 0 && coGmsWaiting.waiting() == 0);
        await().atMost(WAIT).until(() -> !guard.keepsSubscriptionsOf(coGm.getId())
                && !guard.keepsSubscriptionsOf(player.getId()));
        assertThat(board.gm.sync()).map(Frame::eventType).doesNotContain("ROLLED", "MAP_UPDATED");
        assertThat(board.snapshot().maps().getFirst().name()).isEqualTo(name);
        board.gm.command(board.mapCommand("rename"), "{\"name\":\"Goes on\"}", "MAP_UPDATED");
    }

    /**
     * A player the owner makes a game master, and a player again: each time their connections are closed with "Your
     * role changed", so the app logs in again in the new role; a connection opened with the game master's login they
     * no longer have is closed as it opens, before it can subscribe to the GM topic.
     */
    @Test
    void aConnectionIsClosedWhenItsParticipantsRoleChanges_andOneWithTheOldRoleAsItOpens() {
        Board board = new Board();
        ParticipantPrincipal pat = board.join("Pat");
        Tab asPlayer = board.connect(pat);
        String role = board.command("participant/" + pat.participantId() + "/role");

        board.gm.command(role, "{\"role\":\"GM\"}", "PARTICIPANT_UPDATED");
        assertThat(asPlayer.closeStatus()).isEqualTo(ParticipantSockets.ROLE_CHANGED);
        ParticipantPrincipal patAsGm = new ParticipantPrincipal(pat.participantId(), board.campaign, Role.GM);
        Tab asGm = board.connect(patAsGm);

        board.gm.command(role, "{\"role\":\"PLAYER\"}", "PARTICIPANT_UPDATED");
        assertThat(asGm.closeStatus()).isEqualTo(ParticipantSockets.ROLE_CHANGED);

        Tab stale = new Tab(login(patAsGm));
        assertThat(stale.closeStatus()).isEqualTo(ParticipantSockets.ROLE_CHANGED);
    }

    /**
     * A token dragged: its moves under way go out unsettled, from memory, and the drop settled where it ends; a drag
     * whose connection closes before the drop ends where the token is stored, sent to everybody as a drop.
     */
    @Test
    void aDragGoesOutUnderWay_andOneWhoseConnectionClosesEndsWhereTheTokenIsStored() {
        Board board = new Board();
        String token = board.id("token");
        String move = board.mapCommand("token/move");

        List<Frame> underWay = board.gm.commandAnswer(move, "{\"tokenId\":\"" + token + "\",\"x\":150,"
                + "\"y\":150,\"done\":false}");
        assertThat(underWay).singleElement().satisfies(moved -> {
            assertThat(moved.eventType()).isEqualTo("TOKEN_MOVED");
            assertThat(moved.body().path("settled").asBoolean()).isFalse();
            assertThat(moved.body().path("token").path("x").asDouble()).isEqualTo(150);
        });
        List<Frame> dropped = board.gm.commandAnswer(move, "{\"tokenId\":\"" + token + "\",\"x\":205,"
                + "\"y\":205,\"done\":true}");
        assertThat(dropped).singleElement().satisfies(moved -> {
            assertThat(moved.body().path("settled").asBoolean()).isTrue();
            assertThat(moved.body().path("token").path("x").asDouble()).isEqualTo(205);
        });
        assertThat(unfinished.from(board.gm.getId())).isEmpty();

        Tab dragging = board.connect(board.gmLogin);
        dragging.commandAnswer(move, "{\"tokenId\":\"" + token + "\",\"x\":400,\"y\":400,\"done\":false}");
        assertThat(unfinished.from(dragging.getId())).hasSize(1);
        dragging.closeNormally();

        // On a thread of its own, which ends the drag and sends where the token is in one turn of the campaign's
        await().atMost(WAIT).until(() -> unfinished.from(dragging.getId()).isEmpty());
        order.lock(board.campaign);
        order.unlock(board.campaign);
        assertThat(board.gm.sync()).filteredOn(frame -> "TOKEN_MOVED".equals(frame.eventType()))
                .map(frame -> frame.body().path("token").path("x").asDouble() + " "
                        + frame.body().path("settled").asBoolean())
                .containsExactly("400.0 false", "205.0 true");
    }

    /**
     * A tab that subscribes to its topic again: that is refused, so each event comes to it once. Its subscriptions are
     * forgotten once it closes.
     */
    @Test
    void aSecondSubscriptionToATopicIsRefused_soEachEventComesOnce() {
        Board board = new Board();

        board.gm.subscribe(BoardEventPublisher.gmTopic(board.campaign));
        List<Frame> answer = board.gm.commandAnswer(board.mapCommand("rename"), "{\"name\":\"Once\"}");

        assertThat(answer).filteredOn(frame -> "MAP_UPDATED".equals(frame.eventType())).hasSize(1);
        assertThat(guard.keepsSubscriptionsOf(board.gm.getId())).isTrue();
        board.gm.closeNormally();
        assertThat(guard.keepsSubscriptionsOf(board.gm.getId())).isFalse();
    }

    /** The commands clients send are handled each on a virtual thread (see WebSocketConfig). */
    @Test
    void commandsAreHandledOnVirtualThreads() throws Exception {
        CompletableFuture<Boolean> virtual = new CompletableFuture<>();

        Objects.requireNonNull(inbound.getExecutor()).execute(() ->
                virtual.complete(Thread.currentThread().isVirtual()));

        assertThat(virtual.get(WAIT.toMillis(), TimeUnit.MILLISECONDS)).isTrue();
    }

    /**
     * More connections than a pool would have threads send commands to a campaign whose turn is taken: each waits on a
     * thread of its own, and another campaign's command, sent after them, is handled meanwhile (on a pool, every
     * thread would wait for the turn, and the commands sent later would wait for a thread). Once the turn is free,
     * every one of them is handled.
     */
    @Test
    void anotherCampaignsCommandsAreHandledWhileManyWaitForOnesTurn() {
        Board busy = new Board();
        Board other = new Board();
        int waiting = 2 * Runtime.getRuntime().availableProcessors() + 8;
        List<Tab> players = new ArrayList<>();
        ParticipantPrincipal player = null;
        for (int i = 0; i < waiting; i++) {
            if (i % ParticipantSockets.MAX_CONNECTIONS == 0) {
                player = busy.join("Pat " + i);
            }
            players.add(busy.connect(player));
        }
        order.lock(busy.campaign);
        try {
            players.forEach(tab -> tab.send(busy.command("roll"), "not a command"));

            other.gm.command(other.mapCommand("rename"), "{\"name\":\"Elsewhere\"}", "MAP_UPDATED");
        } finally {
            order.unlock(busy.campaign);
        }
        assertThat(players).allSatisfy(tab -> assertThat(tab.sync()).filteredOn(Frame::isError)
                .map(Frame::errorMessage).containsExactly("Invalid command"));
    }

    /**
     * A participant's connections past {@value ParticipantSockets#MAX_CONNECTIONS} are refused, and those open stay
     * open; once one of them has closed with nothing it sent waiting, a new one may open.
     */
    @Test
    void aParticipantsConnectionsPastTheLimitAreRefused() {
        Board board = new Board();
        List<Tab> open = new ArrayList<>(List.of(board.gm));
        while (open.size() < ParticipantSockets.MAX_CONNECTIONS) {
            open.add(board.connect(board.gmLogin));
        }

        Tab refused = new Tab(login(board.gmLogin));

        assertThat(refused.closeStatus()).isEqualTo(ParticipantSockets.TOO_MANY);
        assertThat(open).allMatch(Tab::isOpen);
        // A closed connection counts until nothing it sent waits to be handled, and its subscriptions are handled on
        // threads of their own: once they have been, closing it counts it out at once
        Tab last = open.getLast();
        WaitingFrames.Connection waiting = last.waiting();
        await().atMost(WAIT).until(() -> waiting.waiting() == 0);
        last.closeNormally();
        Tab again = board.connect(board.gmLogin);
        assertThat(again.isOpen()).isTrue();
        assertThat(again.sync()).isEmpty();
    }

    /** A connection without a campaign login (a sign-in alone) is refused, as Spring Security refuses its handshake. */
    @Test
    void aConnectionWithoutACampaignLoginIsRefused() {
        Tab signedIn = new Tab(new OAuth2AuthenticationToken(new DefaultOAuth2User(List.of(), Map.of("sub", "1"),
                "sub"), List.of(), "google"));

        assertThat(signedIn.closeStatus()).isEqualTo(ParticipantSockets.NOT_LOGGED_IN);
    }

    /**
     * A connection's commands wait in memory, one behind the other, while one of them waits for its campaign's turn:
     * once those waiting come to more than {@link WaitingFrames#MAX_BYTES}, the connection is closed, and what it had
     * waiting is dropped. What has been handled no longer counts, so a connection may send that much again and again.
     */
    @Test
    void aConnectionWithTooMuchWaitingIsClosed_whatWasHandledNoLongerCounts() {
        Board board = new Board();
        String large = "\"" + "x".repeat(100_000) + "\""; // JSON, but no command's
        int fits = (int) (WaitingFrames.MAX_BYTES / 100_000) - 2;
        for (int round = 0; round < 2; round++) {
            order.lock(board.campaign);
            try {
                for (int i = 0; i < fits; i++) {
                    board.gm.send(board.mapCommand("rename"), large);
                }
                assertThat(board.gm.isOpen()).isTrue();
            } finally {
                order.unlock(board.campaign);
            }
            assertThat(board.gm.sync()).filteredOn(Frame::isError).map(Frame::errorMessage)
                    .containsOnly("Invalid command");
        }

        Tab player = board.player();
        String name = board.snapshot().maps().getFirst().name();
        order.lock(board.campaign);
        try {
            board.gm.send(board.mapCommand("rename"), large); // under way, waiting for the turn
            board.gm.send(board.mapCommand("rename"), "{\"name\":\"Never renamed\"}"); // waiting behind it
            for (int i = 0; i < 2 * fits && board.gm.isOpen(); i++) {
                board.gm.send(board.mapCommand("rename"), large);
            }
            assertThat(board.gm.closeStatus()).isEqualTo(ParticipantSockets.TOO_MUCH_WAITING);
        } finally {
            order.unlock(board.campaign);
        }
        // What waited was dropped, the rename too: nothing waits any more, and nothing comes of it
        WaitingFrames.Connection waiting = board.gm.waiting();
        await().atMost(WAIT).until(() -> waiting.waiting() == 0);
        await().during(Duration.ofMillis(300)).atMost(WAIT)
                .until(() -> board.snapshot().maps().getFirst().name().equals(name));
        // The campaign goes on (another participant's tab: the game master's own may still hear of the command that
        // was under way, which their errors queue sends every tab of theirs)
        assertThat(player.sync()).isEmpty();
    }

    /** All parts of a command sent in several messages wait with it, not only the last. */
    @Test
    void aConnectionWithTooMuchWaitingIsClosed_alsoWhenItsCommandsComeInParts() {
        Board board = new Board();
        Tab player = board.player();
        String large = "SEND\ndestination:" + board.mapCommand("ping") + "\ncontent-type:application/json\n\n\""
                + "x".repeat(100_000);
        order.lock(board.campaign);
        try {
            for (int i = 0; i < WaitingFrames.MAX_BYTES / 100_000 + 2 && player.isOpen(); i++) {
                player.message(large);
                player.message("\"\0");
            }
            assertThat(player.closeStatus()).isEqualTo(ParticipantSockets.TOO_MUCH_WAITING);
        } finally {
            order.unlock(board.campaign);
        }
        WaitingFrames.Connection waiting = player.waiting();
        await().atMost(WAIT).until(() -> waiting.waiting() == 0);
        assertThat(board.gm.isOpen()).isTrue();
    }

    /**
     * Each command waiting counts as a kilobyte at least, about what it takes in memory, however short it was sent:
     * a WebSocket message of thousands of tiny commands behind one that waits for its campaign's turn closes the
     * connection, though the message itself is small, and none of it is queued: it is not read past the limit. The
     * log says so in one line, at info level: a client may do it again and again.
     */
    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void aConnectionWithTooManyTinyCommandsWaitingIsClosed(CapturedOutput output) {
        Board board = new Board();
        int tooMany = (int) (WaitingFrames.MAX_BYTES / WaitingFrames.COMMAND_BYTES) + 100;
        StringBuilder message = new StringBuilder("SEND\ndestination:" + board.command("roll")
                + "\ncontent-type:application/json\n\n\"waits\"");
        for (int i = 0; i < tooMany; i++) {
            message.append("\0SEND\n\n");
        }
        assertThat(message.length()).isLessThan(64 * 1024);
        // Its setup handled, before the channel's interceptors change
        board.gm.sync();

        // What of the connection reaches the channel past its own interceptors (after them)
        List<StompCommand> queued = new CopyOnWriteArrayList<>();
        ChannelInterceptor counting = new ChannelInterceptor() {
            @Override
            public Message<?> preSend(Message<?> sent, MessageChannel channel) {
                if (board.gm.getId().equals(SimpMessageHeaderAccessor.getSessionId(sent.getHeaders()))) {
                    queued.add(StompHeaderAccessor.wrap(sent).getCommand());
                }
                return sent;
            }
        };
        inbound.addInterceptor(counting);
        // And what enters the channel at all: none of the message's commands, not even to be dropped there
        List<StompCommand> entering = new CopyOnWriteArrayList<>();
        ChannelInterceptor first = new ChannelInterceptor() {
            @Override
            public Message<?> preSend(Message<?> sent, MessageChannel channel) {
                if (board.gm.getId().equals(SimpMessageHeaderAccessor.getSessionId(sent.getHeaders()))) {
                    entering.add(StompHeaderAccessor.wrap(sent).getCommand());
                }
                return sent;
            }
        };
        inbound.addInterceptor(0, first);
        try {
            order.lock(board.campaign);
            try {
                board.gm.frame(message.toString());
                assertThat(board.gm.closeStatus()).isEqualTo(ParticipantSockets.TOO_MUCH_WAITING);
            } finally {
                order.unlock(board.campaign);
            }
            WaitingFrames.Connection waiting = board.gm.waiting();
            await().atMost(WAIT).until(() -> waiting.waiting() == 0);
            // The connection's end alone (its DISCONNECT, which ends it in the broker), none of the message's commands
            await().atMost(WAIT).until(() -> queued.contains(StompCommand.DISCONNECT));
            assertThat(queued).doesNotContain(StompCommand.SEND);
            assertThat(entering).doesNotContain(StompCommand.SEND);
            assertThat(linesAbout(output, board.gm)).singleElement().asString().contains(" INFO ")
                    .contains("Too many commands waiting");
            assertThat(output.getAll()).doesNotContain(" ERROR ").doesNotContain(" WARN ");
        } finally {
            inbound.removeInterceptor(first);
            inbound.removeInterceptor(counting);
        }
    }

    /** A pong or an empty message holds nothing of a command, so any number of them may come. */
    @Test
    void pongsAndEmptyMessagesDoNotCloseTheConnection() {
        Tab tab = new Board().player();

        for (int i = 0; i <= ClientFrames.MAX_PIECES; i++) {
            tab.message(new PongMessage(ByteBuffer.wrap(new byte[]{1, 2})));
            tab.message("");
        }

        assertThat(tab.sync()).isEmpty();
    }

    /** The STOMP handler would log an ERROR with a stack trace for it: here one line, and the connection is closed. */
    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void aLengthThatCannotBeClosesTheConnection_withoutAnError(CapturedOutput output) {
        Tab tab = new Tab(login(new Board().join("Pat")));
        tab.connect();

        tab.message("SEND\ndestination:/app/x\ncontent-length:2000000000\n\nx\0");
        assertThat(tab.closeStatus()).isEqualTo(ParticipantSockets.OUT_OF_ORDER);

        assertThat(output.getAll()).doesNotContain(" ERROR ");
    }

    /** A command in several messages is handled as one; in more than allowed it closes the connection. */
    @Test
    void aCommandInTooManyMessagesClosesTheConnection() {
        Board board = new Board();
        Tab tab = new Tab(login(board.join("Pat")));
        tab.connect();
        String ping = "SEND\ndestination:" + board.mapCommand("ping") + "\ncontent-type:application/json\n\n";

        tab.message(ping);
        tab.message("{\"x\":10,");
        tab.message("\"y\":10}\0");
        await().atMost(WAIT).until(() -> board.gm.sync().stream().anyMatch(frame -> "PING".equals(frame.eventType())));

        tab.message(ping);
        for (int piece = 1; piece <= ClientFrames.MAX_PIECES; piece++) {
            tab.message(" ");
        }

        assertThat(tab.closeStatus()).isEqualTo(ParticipantSockets.OUT_OF_ORDER);
    }

    /**
     * The STOMP handler goes on with every frame of a message: each frame before CONNECT would be refused with an ERROR
     * line in the log, thousands for one message. The connection is closed at the first, and the log says so in one
     * line, at info level.
     */
    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void framesBeforeConnectCloseTheConnection_withOneLineInTheLog(CapturedOutput output) {
        Board board = new Board();
        Tab tab = new Tab(login(board.join("Pat")));

        tab.message(("SEND\ndestination:" + board.mapCommand("ping") + "\n\n{\"x\":1,\"y\":1}\0").repeat(500)
                + "CONNECT\naccept-version:1.2\nheart-beat:0,0\n\n\0");

        assertThat(tab.closeStatus()).isEqualTo(ParticipantSockets.OUT_OF_ORDER);
        WaitingFrames.Connection waiting = tab.waiting();
        await().atMost(WAIT).until(() -> waiting.waiting() == 0);
        assertThat(board.gm.sync()).map(Frame::eventType).doesNotContain("PING");
        assertThat(sessionsOf(stompHandler())).doesNotContain(tab.getId());
        assertThat(linesAbout(output, tab)).singleElement().asString().contains(" INFO ")
                .contains("Frames out of order");
        assertThat(output.getAll()).doesNotContain(" ERROR ").doesNotContain(" WARN ")
                .doesNotContain("Unknown session");
    }

    /** The lines of the log that name the tab's connection. */
    private static List<String> linesAbout(CapturedOutput output, Tab tab) {
        Pattern connection = Pattern.compile(Pattern.quote(tab.getId()) + "\\b");
        return output.getAll().lines().filter(line -> connection.matcher(line).find()).toList();
    }

    /**
     * A closed connection counts among its participant's until what it sent has been handled: while the campaign is
     * busy, a participant whose connections closed with commands waiting, by the tab or by the server, opens no more
     * than they may have open, and has no more waiting than those may; once what waited is handled, a new one opens.
     */
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void aClosedConnectionCountsAmongItsParticipantsUntilWhatItSentHasBeenHandled(boolean closedByTheServer) {
        Board board = new Board();
        String large = "\"" + "x".repeat(100_000) + "\""; // JSON, but no command's
        int fits = (int) (WaitingFrames.MAX_BYTES / 100_000) - 2;
        List<Tab> tabs = new ArrayList<>(List.of(board.gm));
        while (tabs.size() < ParticipantSockets.MAX_CONNECTIONS) {
            tabs.add(board.connect(board.gmLogin));
        }
        order.lock(board.campaign);
        try {
            for (Tab tab : tabs) {
                for (int i = 0; i < fits; i++) {
                    tab.send(board.mapCommand("rename"), large);
                }
                assertThat(tab.isOpen()).isTrue();
            }
            if (closedByTheServer) {
                sockets.close(board.gmLogin.participantId(), ParticipantSockets.ROLE_CHANGED);
            } else {
                tabs.forEach(Tab::closeNormally);
            }
            assertThat(tabs).noneMatch(Tab::isOpen);

            Tab refused = new Tab(login(board.gmLogin));

            assertThat(refused.closeStatus()).isEqualTo(ParticipantSockets.TOO_MANY);
            assertThat(tabs.stream().mapToLong(tab -> tab.waiting().waiting()).sum())
                    .isPositive()
                    .isLessThanOrEqualTo(ParticipantSockets.MAX_CONNECTIONS * WaitingFrames.MAX_BYTES);
        } finally {
            order.unlock(board.campaign);
        }
        await().atMost(Duration.ofSeconds(60)).until(() -> tabs.stream().allMatch(tab -> tab.waiting().waiting() == 0));
        await().atMost(WAIT).until(() -> new Tab(login(board.gmLogin)).isOpen());
    }

    /**
     * A command under way, which has left its connection's queue and waits for its campaign's turn, counts until it has
     * been handled: while the campaign is busy, a participant whose connections each closed with one command under way
     * opens no more than they may have open; once those are handled, a new one opens.
     */
    @Test
    void aCommandUnderWayCountsUntilItHasBeenHandled() {
        Board board = new Board();
        String large = "\"" + "x".repeat(100_000) + "\""; // JSON, but no command's
        board.gm.closeNormally();
        List<Tab> closed = new ArrayList<>();
        order.lock(board.campaign);
        try {
            for (int i = 0; i < ParticipantSockets.MAX_CONNECTIONS; i++) {
                Tab tab = board.connect(board.gmLogin);
                tab.send(board.mapCommand("rename"), large);
                tab.closeNormally();
                closed.add(tab);
            }

            Tab refused = new Tab(login(board.gmLogin));

            assertThat(refused.closeStatus()).isEqualTo(ParticipantSockets.TOO_MANY);
            assertThat(closed).allMatch(tab -> tab.waiting().waiting() > 0);
        } finally {
            order.unlock(board.campaign);
        }
        await().atMost(WAIT).until(() -> closed.stream().allMatch(tab -> tab.waiting().waiting() == 0));
        await().atMost(WAIT).until(() -> new Tab(login(board.gmLogin)).isOpen());
    }

    /**
     * Frames the STOMP handler does not queue count nothing once their message has been read: a connection that sent
     * them and closed no longer counts among its participant's, and the participant may open as many again.
     */
    @ParameterizedTest(name = "{0}")
    @MethodSource("framesThatAreNotQueued")
    void framesThatAreNotQueuedCountNothingOnceRead(String what, boolean connectFirst, List<String> messages) {
        Board board = new Board();
        board.gm.closeNormally();
        for (int i = 0; i <= ParticipantSockets.MAX_CONNECTIONS; i++) {
            Tab tab = new Tab(login(board.gmLogin));
            assertThat(tab.isOpen()).as("tab %d", i).isTrue();
            if (connectFirst) {
                tab.connect();
            }
            messages.forEach(tab::message);
            await().atMost(WAIT).until(() -> tab.waiting().waiting() == 0);
            tab.closeNormally();
        }

        await().atMost(WAIT).until(() -> new Tab(login(board.gmLogin)).isOpen());
    }

    static Stream<Arguments> framesThatAreNotQueued() {
        return Stream.of(
                Arguments.of("cut short", true, List.of("SEND\ndestination:/app/x\n\n")),
                Arguments.of("in two messages", true, List.of("SEND\ndestination:/app/x\n\n\"x", "\"\0")),
                Arguments.of("shorter than its length", true,
                        List.of("SEND\ndestination:/app/x\ncontent-length:100\n\nshort\0")),
                Arguments.of("not well formed", true, List.of("SEND\nbad\n\n\0")),
                Arguments.of("a SUBSCRIBE with a body", true,
                        List.of("SUBSCRIBE\nid:s-1\ndestination:/user/queue/errors\n\nbody\0")),
                Arguments.of("before CONNECT", false, List.of("SEND\ndestination:/app/x\n\n\0")),
                Arguments.of("a heart-beat before CONNECT", false, List.of("\n")),
                Arguments.of("a second CONNECT", true,
                        List.of("CONNECT\naccept-version:1.2\nheart-beat:0,0\n\n\0")),
                Arguments.of("a heart-beat that is no number", false,
                        List.of("CONNECT\naccept-version:1.2\nheart-beat:x,y\n\n\0")));
    }

    /**
     * A player asks to follow the game master's view: the game master is asked, and the view they share goes to that
     * player alone, on their own queue.
     */
    @Test
    void aPlayerWhoAsksForTheGameMastersViewIsSentIt() {
        Board board = new Board();
        Tab player = board.player();

        player.send(board.command("gm-view/request"), null);
        assertThat(player.sync()).isEmpty();
        assertThat(board.gm.sync()).map(Frame::eventType).containsExactly("GM_VIEW_REQUEST");

        board.gm.send(board.command("gm-view/publish"), "{\"mapId\":\"" + board.firstMap + "\",\"centerX\":10,"
                + "\"centerY\":20,\"scale\":1.5}");
        assertThat(board.gm.sync()).isEmpty();
        assertThat(player.sync()).singleElement().satisfies(view -> {
            assertThat(view.destination()).isEqualTo("/user/queue/gm-view");
            assertThat(view.body().path("gmView").path("scale").asDouble()).isEqualTo(1.5);
        });
    }

    /**
     * What the players' topic carries of what the game master does, on a map shown to the players (without fog): a
     * hidden note, NPC or object not at all; a note once revealed, without its GM text, and gone when hidden again; an
     * NPC or object once revealed; a secret door as a plain wall. A hidden roll goes to the game master and, on their
     * own queue, the player who rolled it.
     */
    @Test
    void thePlayersAreSentWhatTheyMaySee() {
        Board board = new Board();
        Tab player = board.player();
        String note = board.id("note");
        assertThat(player.sync()).isEmpty();

        board.gm.command(board.mapCommand("note/update"), "{\"noteId\":\"" + note + "\",\"title\":\"Pit\","
                + "\"playerText\":\"A pit\",\"gmText\":\"Ten feet\",\"revealed\":true}", "NOTE_UPDATED");
        assertThat(player.sync()).singleElement().satisfies(shown -> {
            assertThat(shown.eventType()).isEqualTo("NOTE_UPDATED");
            assertThat(shown.body().path("note").path("playerText").asString()).isEqualTo("A pit");
            assertThat(shown.body().toString()).doesNotContain("Ten feet");
        });
        board.gm.command(board.mapCommand("note/update"), "{\"noteId\":\"" + note + "\",\"title\":\"Pit\","
                + "\"revealed\":false}", "NOTE_UPDATED");
        assertThat(player.sync()).map(Frame::eventType).containsExactly("NOTE_REMOVED");

        String npc = board.id("token");
        String object = board.id("object");
        assertThat(player.sync()).isEmpty();
        board.gm.command(board.mapCommand("token/reveal"), "{\"tokenId\":\"" + npc + "\",\"revealed\":true}",
                "TOKEN_UPDATED");
        board.gm.command(board.mapCommand("object/update"), "{\"objectId\":\"" + object + "\",\"name\":\"Crate\","
                + "\"width\":50,\"height\":50,\"playersCanMove\":false,\"revealed\":true,\"blocksVision\":false,"
                + "\"round\":false,\"color\":\"#885522\"}", "OBJECT_UPDATED");
        assertThat(player.sync()).map(Frame::eventType).containsExactly("TOKEN_UPDATED", "OBJECT_UPDATED");

        board.id("secretDoor");
        assertThat(player.sync()).singleElement().satisfies(wall ->
                assertThat(wall.body().path("wall").path("kind").asString()).isEqualTo("WALL"));

        player.send(board.command("roll"), "{\"notation\":\"1d6\",\"hidden\":true}");
        assertThat(player.sync()).singleElement().satisfies(roll -> {
            assertThat(roll.destination()).isEqualTo("/user/queue/roll");
            assertThat(roll.eventType()).isEqualTo("ROLLED");
        });
        assertThat(board.gm.sync()).map(Frame::eventType).containsExactly("ROLLED");
    }

    /**
     * A handout reaches a player only on their own queue: nothing while it is hidden; revealed, without its GM text;
     * opened, to open; hidden again, gone. The players' topic never carries it.
     */
    @Test
    void aHandoutGoesToThePlayersItIsForOnTheirOwnQueue_withoutItsGmText() {
        Board board = new Board();
        Tab player = board.player();
        String handout = board.id("handout");
        assertThat(player.sync()).isEmpty();
        String letter = "{\"handoutId\":\"" + handout + "\",\"title\":\"Letter\",\"playerText\":\"Dear Sir\","
                + "\"gmText\":\"Forged\",\"toAll\":true,\"players\":[],\"revealed\":";

        board.gm.command(board.command("handout/update"), letter + "true}", "HANDOUT_UPDATED");
        assertThat(player.sync()).singleElement().satisfies(shown -> {
            assertThat(shown.destination()).isEqualTo("/user/queue/handout");
            assertThat(shown.eventType()).isEqualTo("HANDOUT_UPDATED");
            assertThat(shown.body().path("handout").path("playerText").asString()).isEqualTo("Dear Sir");
            assertThat(shown.body().toString()).doesNotContain("Forged");
        });
        board.gm.command(board.command("handout/open"), "{\"handoutId\":\"" + handout + "\"}", "HANDOUT_OPENED");
        assertThat(player.sync()).map(Frame::destination, Frame::eventType)
                .containsExactly(tuple("/user/queue/handout", "HANDOUT_OPENED"));
        board.gm.command(board.command("handout/update"), letter + "false}", "HANDOUT_UPDATED");
        assertThat(player.sync()).map(Frame::eventType).containsExactly("HANDOUT_REMOVED");
    }

    /**
     * A connection listens to its own queues only, by the names the app uses: whatever else it subscribes to under
     * {@code /user/}, nothing sent privately in another campaign reaches it (the GM's hidden roll, a handout for one
     * player), and what is sent privately still reaches the people it is for.
     */
    @ParameterizedTest
    @ValueSource(strings = {"/user/queue/*", "/user/queue/**", "/user/queue/roll*", "/user/queue/{name:.*}",
            "/user/queue/{name:.*)|(.*}", "/user/queue/{name:.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*.*Z}"})
    void nothingSentPrivatelyInOneCampaignReachesAnother_whateverItSubscribesTo(String destination) {
        Board first = new Board();
        ParticipantPrincipal patLogin = first.join("Pat");
        Tab pat = first.connect(patLogin);
        String handout = first.id("handout");
        assertThat(pat.sync()).isEmpty();
        Board second = new Board();
        Tab stranger = second.player();
        stranger.subscribe(destination);
        // Handled, as the tab's frames are in order, before anything is sent in the first campaign
        stranger.sync();
        stranger.unread();

        assertThat(first.gm.commandAnswer(first.command("roll"), "{\"notation\":\"1d20\",\"hidden\":true}"))
                .filteredOn(frame -> "ROLLED".equals(frame.eventType())).map(Frame::destination)
                .contains("/user/queue/roll");
        first.gm.command(first.command("handout/update"), "{\"handoutId\":\"" + handout + "\",\"title\":\"Letter\","
                + "\"playerText\":\"For Pat\",\"gmText\":\"\",\"toAll\":false,\"players\":[\""
                + patLogin.participantId() + "\"],\"revealed\":true}", "HANDOUT_UPDATED");

        assertThat(pat.sync()).map(Frame::destination, Frame::eventType)
                .containsExactly(tuple("/user/queue/handout", "HANDOUT_UPDATED"));
        // Everything it was sent, also what its sync may leave unread when frames not its own come in between
        List<Frame> received = new ArrayList<>(stranger.sync());
        received.addAll(stranger.unread());
        assertThat(received).map(Frame::eventType).as("what reached a player of another campaign")
                .doesNotContain("ROLLED", "HANDOUT_UPDATED");
    }

    /** The broker matches each subscription to the destination it names, and takes none as a pattern of several. */
    @Test
    void theBrokerTakesNoSubscriptionAsAPattern() {
        DefaultSubscriptionRegistry registry = (DefaultSubscriptionRegistry) broker.getSubscriptionRegistry();

        assertThat(registry.getPathMatcher().isPattern("/queue/{name:.*}-user1")).isFalse();
        assertThat(registry.getPathMatcher().match("/queue/*", "/queue/roll-user1")).isFalse();
    }

    /**
     * What a client sends reaches others only as the app's commands make it: no other frame, to a campaign's topic, to
     * someone's own queue or to a command of its campaign, reaches anybody or any handler.
     */
    @Test
    void aClientsFramesReachOthersOnlyThroughTheAppsCommands() {
        Board board = new Board();
        Tab player = board.player();
        for (String destination : List.of(BoardEventPublisher.gmTopic(board.campaign),
                BoardEventPublisher.playersTopic(board.campaign),
                "/user/" + board.gmLogin.participantId() + "/queue/roll")) {
            player.frame("MESSAGE\ndestination:" + destination + "\nsubscription:sub-1\nmessage-id:m-1\n"
                    + "content-type:application/json\n\n{\"type\":\"MADE_UP\"}");
        }
        player.frame("MESSAGE\ndestination:" + board.mapCommand("ping") + "\nsubscription:sub-1\nmessage-id:m-2\n"
                + "content-type:application/json\n\n{\"x\":10,\"y\":10}");

        // The player's frames are handled in order, so by its sync the broker has passed on whatever it got of them
        assertThat(player.sync()).map(Frame::eventType).doesNotContain("MADE_UP", "PING");
        assertThat(board.gm.sync()).map(Frame::eventType).doesNotContain("MADE_UP", "PING");
    }

    /**
     * A connection subscribes to nothing and sends no command once it has disconnected: what follows its DISCONNECT is
     * dropped, and the connection is closed. What it sent before is handled (the command before it).
     */
    @Test
    void aConnectionSubscribesToNothingAndSendsNothingOnceItHasDisconnected() {
        Board board = new Board();
        String players = BoardEventPublisher.playersTopic(board.campaign);
        Tab tab = new Tab(login(board.join("Pat")));
        tab.connect();
        String ping = "SEND\ndestination:" + board.mapCommand("ping") + "\ncontent-type:application/json\n\n";

        tab.frame(ping + "{\"x\":10,\"y\":10}\0DISCONNECT\nreceipt:bye\n\n\0SUBSCRIBE\nid:sub-1\ndestination:"
                + players + "\n\n\0" + ping + "{\"x\":20,\"y\":20}");

        assertThat(tab.closeStatus()).isEqualTo(ParticipantSockets.OUT_OF_ORDER);
        List<JsonNode> pings = new ArrayList<>();
        await().atMost(WAIT).until(() -> {
            board.gm.sync().stream().filter(frame -> "PING".equals(frame.eventType())).map(Frame::body)
                    .forEach(pings::add);
            return !pings.isEmpty();
        });
        assertThat(board.gm.sync()).map(Frame::eventType).doesNotContain("PING");
        assertThat(pings).singleElement()
                .satisfies(event -> assertThat(event.get("ping").get("x").asDouble()).isEqualTo(10));
        assertThat(guard.keepsSubscriptionsOf(tab.getId())).isFalse();
        assertThat(subscribersTo(players)).doesNotContainKey(tab.getId());
    }

    /**
     * A connection that ends while one of its messages is handled keeps no session, in the broker or in the STOMP
     * handler, whatever the rest of the message holds.
     */
    @Test
    void aConnectionEndedWhileItsMessageIsHandledKeepsNoSession() {
        Board board = new Board();
        ParticipantPrincipal pat = board.join("Pat");
        String players = BoardEventPublisher.playersTopic(board.campaign);
        List<String> closed = new ArrayList<>();
        for (String first : List.of("SEND\ndestination:/app/x\n\n", "SUBSCRIBE\nid:s\ndestination:/user/queue/roll\n\n")) {
            Tab tab = new Tab(login(pat));
            tab.frame(first + "\0CONNECT\naccept-version:1.2\nheart-beat:0,0\n\n\0SUBSCRIBE\nid:sub-1\ndestination:"
                    + players + "\n\n");
            assertThat(tab.isOpen()).as("ended").isFalse();
            closed.add(tab.getId());
        }

        await().atMost(WAIT).untilAsserted(() -> {
            assertThat(sessionsOf(broker)).as("the broker's sessions").doesNotContainAnyElementsOf(closed);
            assertThat(sessionsOf(stompHandler())).as("the STOMP handler's sessions").doesNotContainAnyElementsOf(closed);
            assertThat(subscribersTo(players)).doesNotContainKeys(closed.toArray(String[]::new));
        });
    }

    /**
     * The broker keeps no session of a connection whose CONNECT it handles after the connection's DISCONNECT went in,
     * which it may when the two are handled at once.
     */
    @Test
    void theBrokerKeepsNoSessionOfAConnectionThatEndedWhileItsConnectWasOnItsWay() {
        Board board = new Board();
        Principal pat = login(board.join("Pat"));
        String connection = "connect-after-end-" + SOCKETS.incrementAndGet();
        Map<String, Object> attributes = new ConcurrentHashMap<>();
        guard.preSend(connectionFrame(StompCommand.DISCONNECT, connection, attributes, pat), inbound);

        Message<byte[]> connect = connectionFrame(StompCommand.CONNECT, connection, attributes, pat);
        broker.handleMessage(connect);
        assertThat(sessionsOf(broker)).as("connected meanwhile").contains(connection);
        guard.afterMessageHandled(connect, inbound, broker, null);

        assertThat(sessionsOf(broker)).doesNotContain(connection);
    }

    /** A frame of the command, as the STOMP handler passes it on for the connection. */
    private static Message<byte[]> connectionFrame(StompCommand command, String connection,
                                                   Map<String, Object> attributes, Principal user) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
        accessor.setSessionId(connection);
        accessor.setSessionAttributes(attributes);
        accessor.setUser(user);
        accessor.setHeader(SimpMessageHeaderAccessor.HEART_BEAT_HEADER, new long[]{0, 0});
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    /** The ids of the sessions an object of Spring's keeps, which it offers no other way to read. */
    private static Set<Object> sessionsOf(Object holder) {
        return Set.copyOf(((Map<?, ?>) Objects.requireNonNull(ReflectionTestUtils.getField(holder, "sessions")))
                .keySet());
    }

    /** The endpoint's STOMP handler. */
    private StompSubProtocolHandler stompHandler() {
        return ((SubProtocolWebSocketHandler) WebSocketHandlerDecorator.unwrap(endpoint())).getProtocolHandlers()
                .stream().filter(StompSubProtocolHandler.class::isInstance).map(StompSubProtocolHandler.class::cast)
                .findFirst().orElseThrow();
    }

    /** A subscription that reaches the broker after its connection closed is not kept there. */
    @Test
    void aSubscriptionThatReachesTheBrokerAfterItsConnectionClosedIsNotKept() {
        Board board = new Board();
        String players = BoardEventPublisher.playersTopic(board.campaign);
        Tab tab = board.player();
        assertThat(tab.sync()).isEmpty();
        assertThat(subscribersTo(players)).containsKey(tab.getId());

        tab.closeNormally();
        await().atMost(WAIT).until(() -> !subscribersTo(players).containsKey(tab.getId()));
        SimpMessageHeaderAccessor late = SimpMessageHeaderAccessor.create(SimpMessageType.SUBSCRIBE);
        late.setSessionId(tab.getId());
        late.setSubscriptionId("sub-late");
        late.setDestination(players);
        late.setSessionAttributes(tab.getAttributes());
        broker.getSubscriptionRegistry()
                .registerSubscription(MessageBuilder.createMessage(new byte[0], late.getMessageHeaders()));

        assertThat(subscribersTo(players)).doesNotContainKey(tab.getId());
    }

    /**
     * The same for a subscription to one of its own queues, which the handler of user destinations passes on to the
     * broker as the connection's.
     */
    @Test
    void aSubscriptionToItsOwnQueueThatReachesTheBrokerAfterItsConnectionClosedIsNotKept() {
        Board board = new Board();
        Tab tab = board.player();
        assertThat(tab.sync()).isEmpty();
        String ownRolls = "/queue/roll-user" + tab.getId();
        assertThat(subscribersTo(ownRolls)).containsKey(tab.getId());

        tab.closeNormally();
        await().atMost(WAIT).until(() -> !subscribersTo(ownRolls).containsKey(tab.getId()));
        SimpMessageHeaderAccessor late = SimpMessageHeaderAccessor.create(SimpMessageType.SUBSCRIBE);
        late.setSessionId(tab.getId());
        late.setSubscriptionId("sub-late");
        late.setDestination("/user/queue/roll");
        late.setUser(tab.getPrincipal());
        late.setSessionAttributes(tab.getAttributes());
        userDestinations.handleMessage(MessageBuilder.createMessage(new byte[0], late.getMessageHeaders()));

        assertThat(subscribersTo(ownRolls)).doesNotContainKey(tab.getId());
    }

    /**
     * The handler of user destinations makes a sender for each connection it passes a subscription to one of its own
     * queues on for, and lets go of it when it handles the connection's DISCONNECT. When the connection closes while
     * its subscription is on its way, the handler may handle the DISCONNECT first: it lets go of the sender all the
     * same.
     */
    @Test
    void theHandlerOfUserDestinationsKeepsNoSenderOfAConnectionWhoseSubscriptionCameAfterItsEnd() throws Exception {
        Board board = new Board();
        Tab tab = new Tab(login(board.join("Pat")));
        tab.connect();
        CountDownLatch subscriptionOnItsWay = new CountDownLatch(1);
        CountDownLatch endHandled = new CountDownLatch(1);
        AtomicInteger subscriptionsHandledAfterTheEnd = new AtomicInteger();
        ExecutorChannelInterceptor endFirst = new ExecutorChannelInterceptor() {
            @Override
            public Message<?> beforeHandle(Message<?> message, MessageChannel channel, MessageHandler handler) {
                if (handler == userDestinations && isTabs(message, SimpMessageType.SUBSCRIBE)) {
                    subscriptionOnItsWay.countDown();
                    try {
                        if (endHandled.await(WAIT.toMillis(), TimeUnit.MILLISECONDS)) {
                            subscriptionsHandledAfterTheEnd.incrementAndGet();
                        }
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                }
                return message;
            }

            @Override
            public void afterMessageHandled(Message<?> message, MessageChannel channel, MessageHandler handler,
                                            Exception ex) {
                if (handler == userDestinations && isTabs(message, SimpMessageType.DISCONNECT)) {
                    endHandled.countDown();
                }
            }

            private boolean isTabs(Message<?> message, SimpMessageType type) {
                return tab.getId().equals(SimpMessageHeaderAccessor.getSessionId(message.getHeaders()))
                        && type == SimpMessageHeaderAccessor.getMessageType(message.getHeaders());
            }
        };
        inbound.addInterceptor(endFirst);
        try {
            tab.subscribe("/user/queue/roll");
            // It may still wait for the CONNECT, which not every handler has handled when the tab hears CONNECTED: closed
            // then, the connection would take it along, and it would never come to the handler.
            assertThat(subscriptionOnItsWay.await(WAIT.toMillis(), TimeUnit.MILLISECONDS)).isTrue();
            tab.closeNormally();

            await().atMost(WAIT).until(() -> subscriptionsHandledAfterTheEnd.get() == 1);
            await().atMost(WAIT).until(() -> tab.waiting().waiting() == 0);
            assertThat(sendersOf(userDestinations)).doesNotContain(tab.getId());
        } finally {
            inbound.removeInterceptor(endFirst);
        }
    }

    /** The connections the handler of user destinations keeps a sender for, which it offers no other way to read. */
    private static Set<Object> sendersOf(MessageHandler userDestinations) {
        Object sending = ReflectionTestUtils.getField(userDestinations, "sendHelper");
        return Set.copyOf(((Map<?, ?>) Objects.requireNonNull(
                ReflectionTestUtils.getField(Objects.requireNonNull(sending), "orderedMessagingTemplates"))).keySet());
    }

    /**
     * A connection told it is connected after its end went by is ended again in the registry of users, on the thread
     * that tells it, which is one of the pool that sends to every client: that thread does not wait for the turn of a
     * campaign the connection was dragging something in, which another may hold for long (a large import, say).
     */
    @Test
    void aConnectionToldItIsConnectedAfterItsEndDoesNotWaitForItsCampaignsTurn() throws Exception {
        Board board = new Board();
        ParticipantPrincipal pat = board.join("Pat");
        Tab tab = new Tab(login(pat));
        tab.connect();
        tab.closeNormally();
        UUID token = UUID.randomUUID();
        SimpMessageHeaderAccessor ack = SimpMessageHeaderAccessor.create(SimpMessageType.CONNECT_ACK);
        ack.setSessionId(tab.getId());
        ack.setUser(tab.getPrincipal());
        SessionConnectedEvent connected = new SessionConnectedEvent(stompHandler(),
                MessageBuilder.createMessage(new byte[0], ack.getMessageHeaders()), tab.getPrincipal());
        ApplicationEventPublisher stompEvents = (ApplicationEventPublisher) Objects.requireNonNull(
                ReflectionTestUtils.getField(stompHandler(), "eventPublisher"));

        order.lock(board.campaign);
        try {
            unfinished.moved(pat.participantId(), token, StoredPositions.Kind.TOKEN, board.campaign, board.firstMap,
                    tab.getId(), false);
            CompletableFuture<Void> told = CompletableFuture.runAsync(() -> {
                SimpAttributesContextHolder.setAttributes(new SimpAttributes(tab.getId(), tab.getAttributes()));
                try {
                    stompEvents.publishEvent(connected);
                } finally {
                    SimpAttributesContextHolder.resetAttributes();
                }
            });

            told.get(WAIT.toMillis(), TimeUnit.MILLISECONDS);
            assertThat(userRegistry.getUser(tab.getPrincipal().getName())).isNull();
        } finally {
            order.unlock(board.campaign);
            unfinished.stop(pat.participantId(), token);
        }
    }

    /** The connections that the broker has subscribed to the destination, with their subscriptions' ids. */
    private Map<String, List<String>> subscribersTo(String destination) {
        SimpMessageHeaderAccessor event = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        event.setDestination(destination);
        return broker.getSubscriptionRegistry()
                .findSubscriptions(MessageBuilder.createMessage(new byte[0], event.getMessageHeaders()));
    }

    /**
     * However a connection subscribes and unsubscribes in frames of its own, it holds one subscription to a destination
     * and gets each event once, until it ends.
     */
    @Test
    void aConnectionGetsEachEventOnce_howeverItSubscribesAndUnsubscribes() {
        Board board = new Board();
        String note = board.id("note");
        String players = BoardEventPublisher.playersTopic(board.campaign);
        Tab tab = new Tab(login(board.join("Pat")));
        tab.connect();
        tab.subscribe("/user/queue/errors");
        tab.subscribe(players);
        String held = "sub-2";
        for (int i = 0; i < 5; i++) {
            tab.frame("UNSUBSCRIBE\nid:" + held + "\ndestination:/app/x\n\n");
            held = "again-" + i;
            tab.frame("SUBSCRIBE\nid:" + held + "\ndestination:" + players + "\n\n");
        }
        tab.frame("SUBSCRIBE\nid:sub-1\ndestination:" + players + "\n\n");
        assertThat(tab.sync()).isEmpty();

        board.gm.command(board.mapCommand("note/update"), "{\"noteId\":\"" + note + "\",\"title\":\"Pit\","
                + "\"playerText\":\"A pit\",\"gmText\":\"\",\"revealed\":true}", "NOTE_UPDATED");

        assertThat(tab.sync()).map(Frame::eventType).containsExactly("NOTE_UPDATED");
    }

    /** The destination after the campaign's or the map's part: "token/add", "settings", "participant/{...}/role". */
    private static String shortName(Command command) {
        String destination = command.destination();
        return destination.startsWith(MAP + "/") ? destination.substring(MAP.length() + 1)
                : destination.substring(APP.length() + 1);
    }

    /** The handler methods Spring's mapping finds for the destination, with new ids for its variables. */
    private List<HandlerMethod> handlersOf(String destination) {
        Matcher variables = PLACEHOLDER.matcher(destination.substring("/app".length()));
        String lookup = variables.replaceAll(_ -> UUID.randomUUID().toString());
        SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        headers.setHeader(DestinationPatternsMessageCondition.LOOKUP_DESTINATION_HEADER, lookup);
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
        Map<SimpMessageMappingInfo, HandlerMethod> methods = handlers.getHandlerMethods();
        return methods.entrySet().stream()
                .filter(entry -> entry.getKey().getMatchingCondition(message) != null)
                .map(Map.Entry::getValue)
                .toList();
    }

    // ---- a campaign and its tabs ----

    /**
     * A new campaign with its game master connected, and what the game master made in it, by name: made through the
     * commands, as the app makes them, when a command first names it.
     */
    private class Board {

        final UUID campaign;
        final String joinCode;
        final ParticipantPrincipal gmLogin;
        final Tab gm;
        final UUID firstMap;
        private final Map<String, String> made = new HashMap<>();

        Board() {
            SessionInfo info = sessions.create(new CreateSessionRequest("Stomp routes", "Morgan"), null);
            campaign = info.sessionId();
            joinCode = info.joinCode();
            gmLogin = new ParticipantPrincipal(info.participantId(), campaign, Role.GM);
            firstMap = snapshot().maps().getFirst().id();
            gm = connect(gmLogin);
            gm.subscribe(BoardEventPublisher.gmTopic(campaign));
            gm.listens();
        }

        /** The destination of a command about the campaign, e.g. "roll". */
        String command(String name) {
            return "/app/session/" + campaign + "/" + name;
        }

        /** The destination of a command about the campaign's first map, e.g. "token/move". */
        String mapCommand(String name) {
            return command("map/" + firstMap + "/" + name);
        }

        BoardSnapshot snapshot() {
            return board(snapshots, gmLogin, campaign);
        }

        /** A player who joins, connected and listening to the players' topic. */
        Tab player() {
            return connect(join("Pat"));
        }

        /** The login of a player who joins the campaign. */
        ParticipantPrincipal join(String name) {
            SessionInfo joined = members.join(new JoinSessionRequest(joinCode, name, null), null).info();
            return new ParticipantPrincipal(joined.participantId(), campaign, Role.PLAYER);
        }

        /**
         * A tab connected with the login, listening to its own queues as the app does (errors, the GM's view, hidden
         * rolls, handouts), and a player's to the players' topic.
         */
        Tab connect(ParticipantPrincipal login) {
            Tab tab = new Tab(login(login));
            tab.connect();
            tab.subscribe("/user/queue/errors");
            tab.subscribe("/user/queue/gm-view");
            tab.subscribe("/user/queue/roll");
            tab.subscribe("/user/queue/handout");
            if (!login.isGm()) {
                tab.subscribe(BoardEventPublisher.playersTopic(campaign));
                tab.listens();
            }
            return tab;
        }

        /** Makes what the command names, and what it needs, before it is sent. */
        void prepare(Command command) {
            render(command.destination());
            render(command.payload());
            command.needs().forEach(this::id);
        }

        /** The text with each name in braces replaced by what it names, made if it is not yet. */
        String render(String text) {
            return text == null ? null : PLACEHOLDER.matcher(text).replaceAll(found -> id(found.group(1)));
        }

        /** The text with the campaign and its first map in place, and a new id for anything else it names. */
        String renderUnmade(String text) {
            return text == null ? null : PLACEHOLDER.matcher(text).replaceAll(found -> switch (found.group(1)) {
                case "sessionId" -> campaign.toString();
                case "mapId" -> firstMap.toString();
                default -> UUID.randomUUID().toString();
            });
        }

        /** The id of what the name stands for; {@code new} is a new id each time. */
        String id(String name) {
            return switch (name) {
                case "sessionId" -> campaign.toString();
                case "new" -> UUID.randomUUID().toString();
                default -> {
                    String id = made.get(name);
                    if (id == null) {
                        id = make(name);
                        made.put(name, id);
                    }
                    yield id;
                }
            };
        }

        /**
         * Makes what the name stands for, as the game master: the first map shown to the players ({@code mapId}), a
         * player, a second map, an NPC (on this map or the second), an unowned PC, a note, a note deleted with an undo
         * id ({@code undo}), objects, a floor texture, floors, a wall, door or secret door, a drawing, the campaign's
         * first state, a fight's entries (of the NPC, {@code entry}, and a free one, {@code lair}), a safety card
         * played ({@code card}); or turns, states, fog, an ask for the GM's view, initiative, a fight or the GM's hand
         * raised, which have no id.
         */
        private String make(String name) {
            String map = command("map/" + firstMap);
            String id = UUID.randomUUID().toString();
            return switch (name) {
                case "mapId" -> {
                    gm.command(map + "/reveal", "{\"revealed\":true}", "MAP_UPDATED");
                    yield firstMap.toString();
                }
                case "participantId" -> join("Pat").participantId().toString();
                case "map2" -> gm.command(command("maps/add"), "{\"name\":\"Cellar\"}", "MAP_ADDED")
                        .path("map").path("id").asString();
                case "token" -> token(map, "NPC");
                case "otherMapsToken" -> token(command("map/" + id("map2")), "NPC");
                case "pc" -> token(map, "PC");
                case "note" -> {
                    gm.command(map + "/note/add", "{\"id\":\"" + id + "\",\"title\":\"Trap\",\"x\":20,\"y\":20}",
                            "NOTE_ADDED");
                    yield id;
                }
                case "handout" -> {
                    gm.command(command("handout/add"), "{\"id\":\"" + id + "\",\"title\":\"Letter\"}",
                            "HANDOUT_UPDATED");
                    yield id;
                }
                case "clock" -> {
                    gm.command(command("clock/add"), "{\"id\":\"" + id + "\",\"name\":\"Guards alerted\","
                            + "\"segments\":6,\"shown\":true}", "CLOCK_UPDATED");
                    yield id;
                }
                case "undo" -> {
                    gm.command(map + "/note/remove", "{\"noteId\":\"" + id("note") + "\",\"undoId\":\"" + id + "\"}",
                            "NOTE_REMOVED");
                    yield id;
                }
                case "object", "object2" -> gm.command(map + "/object/add", "{\"name\":\"Crate\",\"x\":250,\"y\":250,"
                        + "\"width\":50,\"height\":50,\"round\":false,\"color\":\"#885522\"}", "OBJECT_ADDED")
                        .path("object").path("id").asString();
                case "texture" -> images.store(gmLogin, campaign, new MockMultipartFile("file", "Planks.png",
                        "image/png", PNG), ImageType.FLOOR).toString();
                case "floor", "floor2" -> {
                    gm.command(map + "/floor/add", render(floor(id)), "FLOOR_ADDED");
                    yield id;
                }
                case "wall", "door", "secretDoor" -> {
                    String kind = switch (name) {
                        case "door" -> "DOOR";
                        case "secretDoor" -> "SECRET_DOOR";
                        default -> "WALL";
                    };
                    gm.command(map + "/wall/add", "{\"x1\":0,\"y1\":300,\"x2\":200,\"y2\":300,\"kind\":\"" + kind
                            + "\",\"id\":\"" + id + "\"}", "WALL_ADDED");
                    yield id;
                }
                case "foundSecretDoor" -> {
                    gm.command(map + "/wall/add", "{\"x1\":0,\"y1\":300,\"x2\":200,\"y2\":300,"
                            + "\"kind\":\"SECRET_DOOR\",\"id\":\"" + id + "\"}", "WALL_ADDED");
                    gm.command(map + "/wall/reveal", "{\"wallId\":\"" + id + "\"}", "WALL_UPDATED");
                    yield id;
                }
                case "stroke" -> {
                    gm.command(map + "/stroke/add", "{\"color\":\"#000000\",\"width\":2,\"points\":[0,0,100,100],"
                            + "\"id\":\"" + id + "\"}", "STROKE_ADDED");
                    yield id;
                }
                case "state" -> snapshot().states().getFirst().id().toString();
                case "turns" -> {
                    gm.command(map + "/turns", "{\"enabled\":true}", "MAP_UPDATED");
                    yield "";
                }
                case "fog" -> {
                    gm.command(map + "/fog-settings", "{\"fogEnabled\":true,\"autoRecalculateFog\":false}",
                            "MAP_UPDATED");
                    yield "";
                }
                case "states" -> {
                    gm.command(map + "/states", "{\"enabled\":true}", "MAP_UPDATED");
                    yield "";
                }
                case "hand" -> {
                    gm.command(command("hand"), "{\"up\":true}", "SIGNALS_CHANGED");
                    yield "";
                }
                case "card" -> gm.command(command("safety"), "{\"kind\":\"PAUSE\"}", "SAFETY_CARD")
                        .path("safetyCard").path("id").asString();
                case "asked" -> {
                    id("mapId");
                    gm.command(command("gm-view/request"), null, "GM_VIEW_REQUEST");
                    yield "";
                }
                case "initiative" -> {
                    initiative.update(gmLogin, campaign, InitiativeRules.DEFAULT);
                    yield "";
                }
                case "fight" -> {
                    id("initiative");
                    // a free entry that goes first, and an NPC rolled at once: the round runs, the free entry's turn
                    gm.command(map + "/combat/start", "{\"entries\":[{\"tokenIds\":[],\"label\":\"Lair\","
                            + "\"value\":50},{\"tokenIds\":[\"" + id("token") + "\"]}]}", "COMBAT_UPDATED");
                    yield "";
                }
                case "entry", "lair" -> {
                    id("fight");
                    String token = id("token");
                    yield snapshot().maps().getFirst().combat().entries().stream()
                            .filter(e -> name.equals("lair") ? e.tokenIds().isEmpty() : e.tokenIds().contains(
                                    UUID.fromString(token)))
                            .findFirst().orElseThrow().id().toString();
                }
                default -> throw new IllegalArgumentException("Nothing to make for " + name);
            };
        }

        /** Adds a token of the type to the map (the destination of its commands), and its id. */
        private String token(String map, String type) {
            return gm.command(map + "/token/add", "{\"type\":\"" + type + "\",\"label\":\"Orc\",\"x\":105,\"y\":105,"
                    + "\"color\":\"#aa0000\"}", "TOKEN_ADDED").path("token").path("id").asString();
        }
    }

    /** A campaign login as the handshake's request carries it (see CampaignLoginFilter). */
    private static Principal login(ParticipantPrincipal login) {
        return UsernamePasswordAuthenticationToken.authenticated(login, null,
                List.of(new SimpleGrantedAuthority("ROLE_" + login.role().name())));
    }

    /** The WebSocket handler of the STOMP endpoint, with its decorators, as the container hands it its sockets. */
    private WebSocketHandler endpoint() {
        return ((SimpleUrlHandlerMapping) endpoints).getUrlMap().values().stream()
                .filter(WebSocketHttpRequestHandler.class::isInstance)
                .map(handler -> ((WebSocketHttpRequestHandler) handler).getWebSocketHandler())
                .findFirst().orElseThrow();
    }

    /**
     * A frame the server sent a tab: its command, destination (as the tab subscribed to it), the {@code message} header
     * of an ERROR frame, and its JSON body.
     */
    private record Frame(StompCommand command, String destination, String message, JsonNode body) {

        /** Whether it is a command's error, on the tab's own error queue. */
        boolean isError() {
            return "/user/queue/errors".equals(destination);
        }

        String errorMessage() {
            return body.path("message").asString();
        }

        /** The type of a board event, on a topic or on the tab's own queues of rolls, views and handouts; null otherwise. */
        String eventType() {
            boolean event = destination != null && destination.startsWith("/topic/")
                    || "/user/queue/gm-view".equals(destination) || "/user/queue/roll".equals(destination)
                    || "/user/queue/handout".equals(destination);
            return event ? body.path("type").asString() : null;
        }
    }

    private static final AtomicInteger SOCKETS = new AtomicInteger();
    /**
     * The errors a tab's {@link Tab#sync} is answered, one right after the other: of a command that cannot be read, and
     * of a ping on a map that is not there. Both go to the tab alone, and no command of these tests is answered both.
     */
    private static final List<String> MARKER = List.of("Invalid command", "Map not found");
    /** Just the start of a PNG: enough to pass the checks of an upload (see TestImages). */
    private static final byte[] PNG = HexFormat.of().parseHex(
            "89504e470d0a1a0a0000000d49484452000000010000000108000000003a7e9b55"
                    + "000000004944415435af061e");

    /**
     * One tab's WebSocket connection, open once the handshake is done: it hands the endpoint's handler the frames the
     * tab sends, as text, and keeps those the server sends it. Its closing is handed on as a container hands it on.
     */
    private class Tab implements WebSocketSession {

        private final String id = "stomp-routes-" + SOCKETS.incrementAndGet();
        private final Principal user;
        private final WebSocketHandler handler = endpoint();
        private final Map<String, Object> attributes = new ConcurrentHashMap<>();
        private final BlockingQueue<Frame> frames = new LinkedBlockingQueue<>();
        private final CompletableFuture<CloseStatus> closed = new CompletableFuture<>();
        private final StompDecoder decoder = new StompDecoder();
        private final AtomicInteger subscriptions = new AtomicInteger();
        private int textLimit = 64 * 1024;
        private int binaryLimit = 64 * 1024;

        Tab(Principal user) {
            this.user = user;
            tabs.add(this);
            try {
                handler.afterConnectionEstablished(this);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }

        /** Sends CONNECT, without heart-beats (nothing is scheduled for the tab), and waits for CONNECTED. */
        void connect() {
            frame("CONNECT\naccept-version:1.2\nhost:localhost\nheart-beat:0,0\n\n");
            Frame connected = next();
            assertThat(connected.command()).as(connected.toString()).isEqualTo(StompCommand.CONNECTED);
        }

        /** Subscribes to the destination, with an id of its own. */
        void subscribe(String destination) {
            frame("SUBSCRIBE\nid:sub-" + subscriptions.incrementAndGet() + "\ndestination:" + destination + "\n\n");
        }

        /**
         * Waits until the tab's subscriptions count: another tab's command may else be handled first, and its event
         * reach nobody. Nobody has done anything yet that the tab is to hear of, so it has been sent nothing.
         */
        void listens() {
            assertThat(sync()).as("what a tab is sent as it connects").isEmpty();
        }

        /** Sends a command with its JSON payload (null for none). */
        void send(String destination, String payload) {
            frame("SEND\ndestination:" + destination + "\ncontent-type:application/json\n\n"
                    + (payload == null ? "" : payload));
        }

        /** Sends a command that is not refused, and the event of the type it makes. */
        JsonNode command(String destination, String payload, String eventType) {
            List<Frame> answer = commandAnswer(destination, payload);
            return answer.stream().filter(frame -> eventType.equals(frame.eventType())).findFirst()
                    .orElseThrow(() -> new AssertionError("No " + eventType + " in " + answer)).body();
        }

        /** Sends a command that is not refused, and what the server sent the tab until it was handled. */
        List<Frame> commandAnswer(String destination, String payload) {
            send(destination, payload);
            List<Frame> answer = sync();
            assertThat(answer).filteredOn(Frame::isError).as(destination).isEmpty();
            return answer;
        }

        /**
         * What the server sent the tab until now: the commands of the {@link #MARKER} are sent, and the frames are
         * taken until their errors come. A connection's commands are handled in order and what is sent to it goes out
         * in order (WebSocketConfig preserves both), so by then everything its earlier commands sent it has come, and
         * everything that other tabs' commands handled before sent it.
         */
        List<Frame> sync() {
            UUID campaign = Principals.from(user).sessionId();
            send("/app/session/" + campaign + "/roll", "not a command");
            send("/app/session/" + campaign + "/map/" + UUID.randomUUID() + "/ping", "{\"x\":0,\"y\":0}");
            List<Frame> before = new ArrayList<>();
            int lastError = -1;
            for (Frame frame = next(); ; frame = next()) {
                if (frame.isError() && frame.errorMessage().equals(MARKER.get(1)) && lastError >= 0
                        && before.get(lastError).errorMessage().equals(MARKER.getFirst())) {
                    before.remove(lastError);
                    return before;
                }
                if (frame.isError()) {
                    lastError = before.size();
                }
                before.add(frame);
            }
        }

        Frame next() {
            try {
                Frame frame = frames.poll(WAIT.toMillis(), TimeUnit.MILLISECONDS);
                assertThat(frame).as("a frame within " + WAIT).isNotNull();
                return frame;
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(e);
            }
        }

        /** What the server sent the tab and nothing has read yet, without waiting for more. */
        List<Frame> unread() {
            List<Frame> unread = new ArrayList<>();
            frames.drainTo(unread);
            return unread;
        }

        CloseStatus closeStatus() {
            return closed.orTimeout(WAIT.toMillis(), TimeUnit.MILLISECONDS).join();
        }

        private void frame(String text) {
            try {
                handler.handleMessage(this, new TextMessage(text + "\0"));
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }

        /** Sends one WebSocket message as it is, its frames ended or not. */
        void message(String text) {
            message(new TextMessage(text));
        }

        void message(WebSocketMessage<?> message) {
            try {
                handler.handleMessage(this, message);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }

        void closeNormally() {
            close(CloseStatus.NORMAL);
        }

        /** What the connection has waiting to be handled, as ParticipantSockets keeps it with the connection. */
        WaitingFrames.Connection waiting() {
            return attributes.values().stream().filter(WaitingFrames.Connection.class::isInstance)
                    .map(WaitingFrames.Connection.class::cast).findFirst().orElseThrow();
        }

        @Override
        public void sendMessage(WebSocketMessage<?> message) {
            List<Message<byte[]>> decoded = decoder.decode(ByteBuffer.wrap(((TextMessage) message).asBytes()));
            for (Message<byte[]> stomp : decoded) {
                StompHeaderAccessor headers = Objects.requireNonNull(
                        MessageHeaderAccessor.getAccessor(stomp, StompHeaderAccessor.class));
                byte[] payload = stomp.getPayload();
                JsonNode body = payload.length == 0 ? json.missingNode() : json.readTree(payload);
                frames.add(new Frame(headers.getCommand(), headers.getDestination(), headers.getMessage(), body));
            }
        }

        @Override
        public void close(CloseStatus status) {
            if (closed.complete(status)) {
                try {
                    handler.afterConnectionClosed(this, status);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }
        }

        @Override
        public void close() {
            close(CloseStatus.NORMAL);
        }

        @Override
        public boolean isOpen() {
            return !closed.isDone();
        }

        @Override
        public String getId() {
            return id;
        }

        @Override
        public URI getUri() {
            return URI.create("ws://localhost/ws");
        }

        @Override
        public HttpHeaders getHandshakeHeaders() {
            return new HttpHeaders();
        }

        @Override
        public Map<String, Object> getAttributes() {
            return attributes;
        }

        @Override
        public Principal getPrincipal() {
            return user;
        }

        @Override
        public InetSocketAddress getLocalAddress() {
            return new InetSocketAddress("localhost", 8080);
        }

        @Override
        public InetSocketAddress getRemoteAddress() {
            return new InetSocketAddress("localhost", 50000);
        }

        @Override
        public String getAcceptedProtocol() {
            return "v12.stomp";
        }

        @Override
        public void setTextMessageSizeLimit(int messageSizeLimit) {
            textLimit = messageSizeLimit;
        }

        @Override
        public int getTextMessageSizeLimit() {
            return textLimit;
        }

        @Override
        public void setBinaryMessageSizeLimit(int messageSizeLimit) {
            binaryLimit = messageSizeLimit;
        }

        @Override
        public int getBinaryMessageSizeLimit() {
            return binaryLimit;
        }

        @Override
        public List<WebSocketExtension> getExtensions() {
            return List.of();
        }

        @Override
        public String toString() {
            return id;
        }
    }
}
