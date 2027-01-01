package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.LimitSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.Base64;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static se.eris.rrpg.remoterpg.MockMvcCsrf.xsrfToken;
import static se.eris.rrpg.remoterpg.QuickWaits.await;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Every route of the API's controllers, through Spring MVC and its security as a browser meets them: each one still
 * reaches its handler (a route lost, or mapped to another method, fails here and not only in the end-to-end tests),
 * and each one but those open to everybody wants a login. The routes are read from Spring's mapping, so a new endpoint
 * is covered at once, and listed here, so one that goes missing fails.
 */
@ApplicationTest
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class RoutesHttpTests {

    /** Every route of the API, as "METHOD path". */
    private static final List<String> ROUTES = List.of(
            "DELETE /api/admin/sessions/{sessionId}",
            "DELETE /api/admin/sessions/{sessionId}/images/{imageId}",
            "GET /api/admin/sessions",
            "GET /api/admin/sessions/{sessionId}/deletion",
            "DELETE /api/admin/sessions/{sessionId}/for-good",
            "GET /api/admin/sessions/trash",
            "GET /api/admin/sessions/ownerless",
            "POST /api/admin/sessions/{sessionId}/restore",
            "GET /api/admin/sessions/{sessionId}/export",
            "GET /api/admin/sessions/{sessionId}/images",
            "GET /api/admin/sessions/{sessionId}/images/{imageId}/data",
            "GET /api/admin/sessions/{sessionId}/pictures",
            "GET /api/admin/sessions/{sessionId}/pictures/summary",
            "PATCH /api/admin/sessions/{sessionId}/images/{imageId}",
            "POST /api/admin/sessions/import",
            "POST /api/admin/sessions/{sessionId}/enter",
            "POST /api/admin/sessions/{sessionId}/images/delete-unused",
            "POST /api/admin/sessions/{sessionId}/images/import",
            "POST /api/admin/sessions/{sessionId}/images/merge-duplicates",
            "POST /api/admin/sessions/{sessionId}/images/{imageId}/original/{originalId}",
            "POST /api/admin/sessions/{sessionId}/images/{imageId}/smaller",
            "GET /api/admin/sessions/{sessionId}/new-owners",
            "PUT /api/admin/sessions/{sessionId}/name",
            "PUT /api/admin/sessions/{sessionId}/owner",

            "DELETE /api/admin/users/{userId}",
            "GET /api/admin/users",
            "GET /api/admin/users/{userId}/deletion",
            "GET /api/admin/users/{userId}/sign-ins",
            "DELETE /api/admin/users/{userId}/sign-ins/{wayId}",
            "PATCH /api/admin/users/{userId}",

            "GET /api/admin/limits",
            "PATCH /api/admin/limits",
            "GET /api/admin/notices",
            "POST /api/admin/notices",
            "PUT /api/admin/notices/{id}",
            "DELETE /api/admin/notices/{id}",
            "POST /api/admin/notices/{id}/put-back",

            "GET /api/admin/messages",
            "PUT /api/admin/messages",
            "POST /api/admin/messages/test",

            "GET /api/admin/backup",
            "POST /api/admin/backup/now",
            "PUT /api/admin/backup/destination",

            "GET /api/auth/status",
            "POST /api/auth/link",
            "POST /api/auth/sign-out",
            "POST /api/auth/telegram",
            "POST /api/auth/telegram/start",

            "DELETE /api/generator/projects/{projectId}",
            "DELETE /api/generator/projects/{projectId}/forms/{name}",
            "DELETE /api/generator/projects/{projectId}/tables/{name}",
            "GET /api/generator/projects",
            "GET /api/generator/projects/public",
            "GET /api/generator/projects/{projectId}",
            "GET /api/generator/projects/{projectId}/download",
            "GET /api/generator/projects/{projectId}/forms",
            "GET /api/generator/projects/{projectId}/forms/{name}",
            "GET /api/generator/projects/{projectId}/tables",
            "GET /api/generator/projects/{projectId}/tables/{name}",
            "GET /api/generator/projects/{projectId}/tables/{name}/variables",
            "GET /api/generator/projects/{projectId}/texts",
            "GET /api/generator/samples",
            "POST /api/generator/projects",
            "POST /api/generator/projects/{projectId}/forms",
            "POST /api/generator/projects/{projectId}/forms/{name}/roll",
            "POST /api/generator/projects/{projectId}/roll",
            "POST /api/generator/projects/{projectId}/samples",
            "POST /api/generator/projects/{projectId}/tables",
            "POST /api/generator/projects/{projectId}/tables/upload",
            "PUT /api/generator/projects/{projectId}",
            "PUT /api/generator/projects/{projectId}/forms/{name}",
            "PUT /api/generator/projects/{projectId}/tables/{name}",

            "DELETE /api/library/images/{imageId}",
            "DELETE /api/library/images/{imageId}/labels/{labelId}",
            "DELETE /api/library/labels/unused",
            "DELETE /api/library/labels/{labelId}",
            "GET /api/library",
            "GET /api/library/images",
            "GET /api/library/images/{imageId}",
            "GET /api/library/images/download",
            "GET /api/library/labels",
            "GET /api/library/parts",
            "GET /api/library/samples",
            "GET /api/library/samples/{key}",
            "PATCH /api/library/images/{imageId}",
            "PATCH /api/library/labels/{labelId}",
            "POST /api/library/images",
            "POST /api/library/images/delete",
            "POST /api/library/images/labels",
            "POST /api/library/images/restore",
            "POST /api/library/images/trash",
            "POST /api/library/labels",
            "PUT /api/library/images/{imageId}/labels/{labelId}",

            "DELETE /api/me/account",
            "GET /api/me",
            "GET /api/me/account",
            "GET /api/me/logins",
            "DELETE /api/me/logins/{participantId}/campaign",
            "GET /api/me/logins/{participantId}/campaign/deletion",
            "GET /api/me/logins/{participantId}/campaign/export",
            "DELETE /api/me/logins/{participantId}/campaign/for-good",
            "POST /api/me/logins/{participantId}/campaign/restore",
            "GET /api/me/logins/{participantId}/campaign/trash-export",
            "POST /api/me/logins/{participantId}/campaign/offer",
            "DELETE /api/me/logins/{participantId}/campaign/offer",
            "POST /api/me/logins/{participantId}/campaign/leave",
            "PUT /api/me/logins/{participantId}/campaign/archived",
            "PUT /api/me/logins/{participantId}/campaign/name",
            "GET /api/me/trash",
            "GET /api/me/logins/{participantId}/picture",
            "GET /api/me/schedules",
            "GET /api/me/logins/{participantId}/schedule",
            "POST /api/me/logins/{participantId}/schedule/sessions",
            "PUT /api/me/logins/{participantId}/schedule/sessions/{plannedId}",
            "POST /api/me/logins/{participantId}/schedule/sessions/{plannedId}/cancel",
            "PUT /api/me/logins/{participantId}/schedule/sessions/{plannedId}/absent",
            "GET /api/me/logins/{participantId}/schedule/sessions/{plannedId}/calendar",
            "GET /api/me/logins/{participantId}/calendar-feed",
            "POST /api/me/logins/{participantId}/calendar-feed/new",
            "GET /api/me/calendar-feed",
            "POST /api/me/calendar-feed/new",
            "GET /api/calendar.ics",
            "POST /api/logout",
            "POST /api/me/logins/{participantId}",
            "PUT /api/me/display-name",
            "GET /api/me/settings",
            "PUT /api/me/settings",
            "GET /api/me/sign-ins",
            "DELETE /api/me/sign-ins/{wayId}",

            "GET /api/sessions/invite",
            "GET /api/notices",
            "GET /api/limits",
            "POST /api/sessions",
            "POST /api/sessions/join",

            "DELETE /api/sessions/{sessionId}/discord",
            "DELETE /api/sessions/{sessionId}/floor-textures/{imageId}",
            "DELETE /api/sessions/{sessionId}/maps/{mapId}/image",
            "GET /api/sessions/{sessionId}/maps/{mapId}/background-design",
            "PUT /api/sessions/{sessionId}/maps/{mapId}/background-design",
            "GET /api/sessions/{sessionId}/board",
            "GET /api/sessions/{sessionId}/creatures",
            "GET /api/sessions/{sessionId}/discord",
            "GET /api/sessions/{sessionId}/images",
            "GET /api/sessions/{sessionId}/images/{imageId}",
            "GET /api/sessions/{sessionId}/maps/{mapId}/export",
            "GET /api/sessions/{sessionId}/maps/{mapId}/preview",
            "GET /api/sessions/{sessionId}/maps/{mapId}/vtt/export",
            "GET /api/sessions/{sessionId}/past-sessions",
            "GET /api/sessions/{sessionId}/past-sessions/log",
            "GET /api/sessions/{sessionId}/rolls",
                        "GET /api/sessions/{sessionId}/sheet-layout/others",
            "GET /api/sessions/{sessionId}/sheets",
            "GET /api/sessions/{sessionId}/stats",
            "GET /api/sessions/{sessionId}/table-projects",
            "GET /api/sessions/{sessionId}/tokens/{tokenId}/sheet",
            "POST /api/sessions/{sessionId}/creatures/roll",
            "POST /api/sessions/{sessionId}/discord/announce",
            "POST /api/sessions/{sessionId}/discord/test",
            "POST /api/sessions/{sessionId}/experience/grant",
            "POST /api/sessions/{sessionId}/hit-points/tables",
            "PUT /api/sessions/{sessionId}/resources",
            "POST /api/sessions/{sessionId}/rest",
            "POST /api/sessions/{sessionId}/rest/undo",
            "PUT /api/sessions/{sessionId}/time",
            "POST /api/sessions/{sessionId}/maps/{mapId}/journeys",
            "POST /api/sessions/{sessionId}/maps/{mapId}/journeys/encounters",
            "POST /api/sessions/{sessionId}/maps/{mapId}/journeys/{journeyId}/on",
            "POST /api/sessions/{sessionId}/maps/{mapId}/journeys/{journeyId}/halt",
            "POST /api/sessions/{sessionId}/maps/{mapId}/journeys/{journeyId}/undo",
            "POST /api/sessions/{sessionId}/time/move",
            "POST /api/sessions/{sessionId}/time/undo",
            "POST /api/sessions/{sessionId}/tokens/{tokenId}/light/new",
            "POST /api/sessions/{sessionId}/images",
            "POST /api/sessions/{sessionId}/images/floor-texture",
            "POST /api/sessions/{sessionId}/images/from-library",
            "POST /api/sessions/{sessionId}/images/from-sample",
            "POST /api/sessions/{sessionId}/join-code",
            "POST /api/sessions/{sessionId}/maps/import",
            "POST /api/sessions/{sessionId}/maps/vtt/import",
            "POST /api/sessions/{sessionId}/maps/{mapId}/objects/import",
            "POST /api/sessions/{sessionId}/maps/{mapId}/vtt/import",
            "POST /api/sessions/{sessionId}/members",
            "POST /api/sessions/{sessionId}/participants/{participantId}/rejoin-key",
            "POST /api/sessions/{sessionId}/past-sessions/delete",
            "POST /api/sessions/{sessionId}/past-sessions/restore",
            "POST /api/sessions/{sessionId}/table-projects/{projectId}/forms/{name}/roll",
            "PUT /api/sessions/{sessionId}/clocks/{clockId}/filled",
            "PUT /api/sessions/{sessionId}/creatures",
            "PUT /api/sessions/{sessionId}/discord",
            "PUT /api/sessions/{sessionId}/discord/options",
            "PUT /api/sessions/{sessionId}/distances",
            "PUT /api/sessions/{sessionId}/gear",
            "PUT /api/sessions/{sessionId}/hit-points",
            "PUT /api/sessions/{sessionId}/initiative",
            "PUT /api/sessions/{sessionId}/maps/{mapId}/image",
            "PUT /api/sessions/{sessionId}/name",
            "PUT /api/sessions/{sessionId}/picture",
            "PUT /api/sessions/{sessionId}/sheet-layout",
            "PUT /api/sessions/{sessionId}/skills",
            "PUT /api/sessions/{sessionId}/states",
            "PUT /api/sessions/{sessionId}/stats",
            "PUT /api/sessions/{sessionId}/tests",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet/experience",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet/resource",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet/gear",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet/hp",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet/stat-modifier");

    /**
     * The routes anybody may use without a login (see SecurityConfig, the sign-in gate being off): creating, importing
     * and joining a campaign, an invite's campaign, the browser's logins and their planned sessions, the calendar feeds
     * (their secret is in the address), the notices and limits, and signing in.
     */
    private static final Set<String> OPEN = Set.of(
            "POST /api/sessions",
            "POST /api/admin/sessions/import",
            "POST /api/sessions/join",
            "GET /api/sessions/invite",
            "GET /api/notices",
            "GET /api/limits",
            "GET /api/me/logins",
            "GET /api/me/schedules",
            "GET /api/me/trash",
            "POST /api/logout",
            "POST /api/me/logins/{participantId}/campaign/restore",
            "DELETE /api/me/logins/{participantId}/campaign/for-good",
            "GET /api/me/logins/{participantId}/campaign/trash-export",
            "GET /api/calendar.ics",
            "GET /api/auth/status",
            "POST /api/auth/link",
            "POST /api/auth/sign-out",
            "POST /api/auth/telegram",
            "POST /api/auth/telegram/start");

    private static final Pattern VARIABLE = Pattern.compile("\\{(\\w+)(:[^}]*)?}");

    @Autowired
    MockMvc mvc;
    @Autowired
    LimitSettings limitSettings;
    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mapping;
    @Autowired
    Users users;
    @Autowired
    AppUserRepository appUsers;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    CampaignOrder order;
    @Autowired
    RequestsInFlight requestsInFlight;
    @Autowired
    GeneratorService generator;
    @Autowired
    CampaignStats campaignStats;

    private final ObjectMapper json = new ObjectMapper();
    /** A server administrator's Google sign-in, which every URL rule lets through. */
    private OAuth2AuthenticationToken admin;

    /** A route: its method and path, the handler it should reach, and whether it takes a file upload. */
    private record Route(String method, String path, HandlerMethod handler, boolean upload) {

        String name() {
            return method + " " + path;
        }
    }

    /** A browser logged in to a campaign: its cookies, the campaign, a join code of it, and the participant. */
    private record Login(Cookie[] cookies, UUID sessionId, String joinCode, UUID participantId) {

        ParticipantPrincipal principal(Role role) {
            return new ParticipantPrincipal(participantId, sessionId, role);
        }
    }

    @BeforeAll
    void signInAnAdmin() {
        admin = newAdmin();
    }

    /** A new server administrator's Google sign-in. */
    private OAuth2AuthenticationToken newAdmin() {
        String subject = UUID.randomUUID().toString();
        String email = "routes-" + subject + "@example.com";
        Users.Account account = Users.Account.google(subject, email, true, "Route Admin");
        users.signedIn(account, null);
        AppUser user = users.userOf(account).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        user.setAdmin(true);
        appUsers.save(user);
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", subject, "email", email, "email_verified", true, "name", "Route Admin"), "sub");
        return new OAuth2AuthenticationToken(google, List.of(), "google");
    }

    /** The API's routes, from Spring's mapping. */
    private List<Route> routes() {
        return mapping.getHandlerMethods().entrySet().stream()
                .filter(entry -> entry.getValue().getBeanType().getPackageName().startsWith("se.eris.rrpg.remoterpg"))
                .flatMap(entry -> {
                    boolean upload = entry.getKey().getConsumesCondition().getConsumableMediaTypes()
                            .contains(MediaType.MULTIPART_FORM_DATA);
                    return entry.getKey().getPatternValues().stream().flatMap(path ->
                            entry.getKey().getMethodsCondition().getMethods().stream().map(method ->
                                    new Route(method.name(), path, entry.getValue(), upload)));
                })
                .sorted(Comparator.comparing(Route::name))
                .toList();
    }

    @Test
    void everyRouteIsKnown_noneLost() {
        assertThat(routes()).map(Route::name).containsExactlyInAnyOrderElementsOf(ROUTES);
        assertThat(ROUTES).hasSize(208).containsAll(OPEN);
    }

    /**
     * A request is counted as its caller's (see RequestsInFlight) once Spring Session has found the browser's session:
     * a game master's change, held while it waits for its campaign's turn, counts as the session of its cookie.
     */
    @Test
    void aRequestIsCountedAsTheSessionOfItsCookie() throws Exception {
        Login gm = createCampaign();
        Cookie cookie = Arrays.stream(gm.cookies()).filter(c -> c.getName().equals("SESSION")).findFirst()
                .orElseThrow();
        String caller = "s:" + new String(Base64.getDecoder().decode(cookie.getValue()), StandardCharsets.UTF_8);
        CompletableFuture<Integer> renamed = new CompletableFuture<>();
        order.lock(gm.sessionId());
        try {
            Thread.ofVirtual().start(() -> {
                try {
                    renamed.complete(mvc.perform(json(MockMvcRequestBuilders.put("/api/sessions/" + gm.sessionId()
                                    + "/name"), "{\"name\":\"Counted\"}").with(xsrfToken()).cookie(gm.cookies()))
                            .andReturn().getResponse().getStatus());
                } catch (Exception e) {
                    renamed.completeExceptionally(e);
                }
            });
            await().atMost(Duration.ofSeconds(5)).until(() -> requestsInFlight.hasCaller(caller));
        } finally {
            order.unlock(gm.sessionId());
        }
        assertThat(renamed.get(5, TimeUnit.SECONDS)).isEqualTo(200);
        await().atMost(Duration.ofSeconds(5)).until(() -> !requestsInFlight.hasCaller(caller));
    }

    /**
     * Every route open to anybody takes only the small bodies of one (see RequestBodyLimit), but for importing a
     * campaign, a file upload, which needs a sign-in (or a game master's login) before it is read.
     */
    @Test
    void everyRouteOpenToAnybodyTakesSmallBodiesOnly() {
        assertThat(OPEN).filteredOn(route -> !route.equals("POST /api/admin/sessions/import"))
                .allSatisfy(route -> {
                    String[] methodAndPath = route.split(" ");
                    String path = VARIABLE.matcher(methodAndPath[1]).replaceAll("ABCD2345");
                    assertThat(RequestBodyLimit.isOpen(new MockHttpServletRequest(methodAndPath[0], path)))
                            .as(route).isTrue();
                });
    }

    /** Every import waits for a place first (see ImportPlaces), as it holds a connection until it is done. */
    @Test
    void everyImportOfAFileTakesAPlace() {
        assertThat(routes()).filteredOn(route -> route.upload() && route.path().endsWith("/import")).hasSize(6)
                .allSatisfy(route -> assertThat(route.handler().hasMethodAnnotation(FileImport.class))
                        .as(route.name()).isTrue());
    }

    @Test
    void everyMappingNamesItsMethods() {
        assertThat(mapping.getHandlerMethods().entrySet()).filteredOn(entry ->
                        entry.getValue().getBeanType().getPackageName().startsWith("se.eris.rrpg.remoterpg"))
                .allSatisfy(entry -> assertThat(entry.getKey().getMethodsCondition().getMethods()).isNotEmpty());
    }

    /**
     * As a game master of a campaign and a server administrator: no URL rule stands in the way. Deleting one's own
     * account deletes an administrator of its own, so the others' stays.
     */
    @TestFactory
    Stream<DynamicTest> everyRouteReachesItsHandler() {
        return routes().stream().map(route -> DynamicTest.dynamicTest(route.name(), () -> {
            Login gm = createCampaign();
            OAuth2AuthenticationToken signIn = route.name().equals("DELETE /api/me/account") ? newAdmin() : admin;
            MvcResult result = mvc.perform(request(route, gm.joinCode()).cookie(gm.cookies())
                    .with(authentication(signIn))).andReturn();

            assertReached(route, result);
        }));
    }

    /** Without any login: the open routes are reached all the same, every other one is refused with 401. */
    @TestFactory
    Stream<DynamicTest> everyRouteButTheOpenOnesWantsALogin() {
        String joinCode = createCampaign().joinCode();
        return routes().stream().map(route -> DynamicTest.dynamicTest(route.name(), () -> {
            MvcResult result = mvc.perform(request(route, joinCode)).andReturn();

            if (OPEN.contains(route.name())) {
                assertReached(route, result);
            } else {
                assertThat(result.getResponse().getStatus()).as(route.name()).isEqualTo(401);
                assertThat(result.getHandler()).as("not reached").isNull();
            }
        }));
    }

    /**
     * A file upload to any route that takes none, from a game master and server administrator whom no URL rule stops:
     * refused before Spring parses the body or chooses a handler (see RequestBodyLimit). The upload routes take one,
     * as {@link #everyRouteReachesItsHandler} shows.
     */
    @TestFactory
    Stream<DynamicTest> aMultipartBodyIsRefusedButByTheUploadRoutes() {
        Login gm = createCampaign();
        return routes().stream().filter(route -> !route.upload()).map(route -> DynamicTest.dynamicTest(route.name(),
                () -> {
                    MvcResult result = mvc.perform(request(route, gm.joinCode(), true).cookie(gm.cookies())
                            .with(authentication(admin))).andReturn();

                    assertThat(result.getResponse().getStatus()).as(route.name()).isEqualTo(415);
                    assertThat(result.getHandler()).as("not reached").isNull();
                }));
    }

    /** Campaign and map files bring back what was there, so they are read whatever an upload may be now. */
    @Test
    void aLowerUploadLimitHoldsPicturesAndOtherFiles_butNotCampaignAndMapFiles() throws Exception {
        Login gm = createCampaign();
        MockMultipartFile large = new MockMultipartFile("file", "large.zip", "application/zip",
                new byte[1024 * 1024 + 1]);
        String campaign = "/api/sessions/" + gm.sessionId();
        limitSettings.change(Map.of("uploadBytes", 1024L * 1024), null);
        try {
            for (String held : List.of(campaign + "/images", campaign + "/maps/vtt/import")) {
                assertThat(uploaded(held, large, gm)).as(held).isEqualTo(413);
            }
            for (String read : List.of("/api/admin/sessions/import", campaign + "/maps/import",
                    "/api/admin/sessions/" + gm.sessionId() + "/images/import")) {
                assertThat(uploaded(read, large, gm)).as(read).isBetween(200, 404);
            }
        } finally {
            limitSettings.change(Map.of("uploadBytes", 100L * 1024 * 1024), null);
        }
    }

    private int uploaded(String path, MockMultipartFile file, Login as) throws Exception {
        return mvc.perform(MockMvcRequestBuilders.multipart(path).file(file).cookie(as.cookies()).with(xsrfToken()))
                .andReturn().getResponse().getStatus();
    }

    @Nested
    @TestInstance(TestInstance.Lifecycle.PER_CLASS)
    class APlayer {

        private Login gm;
        private Login player;

        @BeforeAll
        void join() throws Exception {
            gm = createCampaign();
            MvcResult joined = mvc.perform(MockMvcRequestBuilders.post("/api/sessions/join").with(xsrfToken())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"joinCode\":\"" + gm.joinCode() + "\",\"displayName\":\"Pat\"}"))
                    .andReturn();
            assertThat(joined.getResponse().getStatus()).isEqualTo(200);
            player = new Login(joined.getResponse().getCookies(), gm.sessionId(), gm.joinCode(), UUID.fromString(
                    json.readTree(joined.getResponse().getContentAsString()).get("participantId").asString()));
        }

        @Test
        void isRefusedWhatOnlyTheGameMasterMayDo() throws Exception {
            String newJoinCode = "/api/sessions/" + gm.sessionId() + "/join-code";

            MvcResult refused = mvc.perform(MockMvcRequestBuilders.post(newJoinCode).with(xsrfToken())
                    .cookie(player.cookies())).andReturn();
            assertThat(refused.getResponse().getStatus()).isEqualTo(403);
            assertThat(refused.getResponse().getContentAsString()).contains("Only the game master can do that");

            assertThat(mvc.perform(MockMvcRequestBuilders.post(newJoinCode).with(xsrfToken())
                    .cookie(gm.cookies()))
                    .andReturn().getResponse().getStatus()).isEqualTo(200);
        }

        /**
         * The creature library is the GM's: a player neither reads, changes nor rolls it, the GM does all three, as the
         * app reads them.
         */
        @Test
        void isRefusedTheCreatureLibrary_whichItsGameMasterKeeps() throws Exception {
            String creatures = "/api/sessions/" + gm.sessionId() + "/creatures";
            UUID project = UUID.randomUUID(); // where Orc was copied from, which is only shown
            String orc = "{\"saved\":[{\"name\":\"Orc\",\"form\":\"name: Orc\\nhp: ${1T1}\",\"description\":"
                    + "\"Grim\",\"color\":\"#556b2f\",\"source\":{\"projectId\":\"" + project
                    + "\",\"name\":\"orch normal.yaml\"}}],\"removed\":[]}";
            String roll = "{\"forms\":[\"name: Orc\\nhp: ${1T1}\",\"name: $[nothing]\"],\"times\":2}";

            assertRefused(MockMvcRequestBuilders.get(creatures).cookie(player.cookies()),
                    "Only the game master can do that");
            assertRefused(json(MockMvcRequestBuilders.put(creatures), orc).cookie(player.cookies()),
                    "Only the game master can do that");
            assertRefused(json(MockMvcRequestBuilders.post(creatures + "/roll"), roll).cookie(player.cookies()),
                    "Only the game master can do that");

            MvcResult saved = mvc.perform(json(MockMvcRequestBuilders.put(creatures), orc).with(xsrfToken())
                    .cookie(gm.cookies())).andReturn();
            assertThat(saved.getResponse().getStatus()).as(saved.getResponse().getContentAsString()).isEqualTo(200);
            JsonNode library = json.readTree(mvc.perform(MockMvcRequestBuilders.get(creatures).cookie(gm.cookies()))
                    .andReturn().getResponse().getContentAsString());
            assertThat(library).hasSize(1);
            JsonNode creature = library.get(0);
            assertThat(creature.get("name").asString()).isEqualTo("Orc");
            assertThat(creature.get("form").asString()).isEqualTo("name: Orc\nhp: ${1T1}");
            assertThat(creature.get("description").asString()).isEqualTo("Grim");
            assertThat(creature.get("size").asDouble()).isEqualTo(1);
            assertThat(creature.get("source").get("projectId").asString()).isEqualTo(project.toString());
            assertThat(creature.get("source").get("name").asString()).isEqualTo("orch normal.yaml");

            MvcResult rolled = mvc.perform(json(MockMvcRequestBuilders.post(creatures + "/roll"), roll)
                    .with(xsrfToken()).cookie(gm.cookies())).andReturn();
            assertThat(rolled.getResponse().getStatus()).as(rolled.getResponse().getContentAsString()).isEqualTo(200);
            JsonNode results = json.readTree(rolled.getResponse().getContentAsString());
            assertThat(results).hasSize(2);
            assertThat(results.get(0).get("rolls")).extracting(JsonNode::asString)
                    .containsExactly("name: Orc\nhp: 1", "name: Orc\nhp: 1");
            assertThat(results.get(0).get("problem").isNull()).isTrue();
            assertThat(results.get(1).get("rolls").isNull()).isTrue();
            assertThat(results.get(1).get("problem").asString())
                    .isEqualTo("Line 1: No table nothing: the campaign links to no table project");
        }

        /**
         * The table projects the campaign links to are its GMs': a player neither lists them nor rolls their forms. A
         * GM (of a campaign of their own here, so the shared one links to no project) lists them and rolls a form, as
         * the app reads them.
         */
        @Test
        void isRefusedTheLinkedTableProjects_whichItsGameMastersUse() throws Exception {
            String path = "/api/sessions/" + gm.sessionId() + "/table-projects";
            assertRefused(MockMvcRequestBuilders.get(path).cookie(player.cookies()),
                    "Only the game master can do that");
            assertRefused(json(MockMvcRequestBuilders.post(path + "/" + UUID.randomUUID() + "/forms/rat.yaml/roll"),
                    "{\"times\":2}").cookie(player.cookies()), "Only the game master can do that");

            Login own = createCampaign();
            ParticipantPrincipal ownGm = own.principal(Role.GM);
            String owner = "routes-" + UUID.randomUUID() + "@example.com";
            UUID project = generator.create(ownGm, owner, new GeneratorProjectRequest("Monsters", "", false)).id();
            generator.createForm(ownGm, owner, project, new GeneratorFormRequest("rat nest.yaml", "name: Rat ${1+1}"));
            campaignStats.update(ownGm, own.sessionId(), Dtos.updateCampaignStats(board(snapshots, ownGm,
                    own.sessionId()).stats(), null, List.of(), List.of(project)), owner);
            String ownPath = "/api/sessions/" + own.sessionId();

            JsonNode listed = json.readTree(mvc.perform(MockMvcRequestBuilders.get(ownPath + "/table-projects")
                    .cookie(own.cookies())).andReturn().getResponse().getContentAsString());
            assertThat(listed).hasSize(1);
            assertThat(listed.get(0).get("id").asString()).isEqualTo(project.toString());
            assertThat(listed.get(0).get("name").asString()).isEqualTo("Monsters");
            assertThat(listed.get(0).get("tables")).isEmpty();
            assertThat(listed.get(0).get("forms")).hasSize(1);
            assertThat(listed.get(0).get("forms").get(0).get("name").asString()).isEqualTo("rat nest.yaml");
            assertThat(listed.get(0).get("forms").get(0).get("content").asString()).isEqualTo("name: Rat ${1+1}");

            MvcResult rolled = mvc.perform(json(MockMvcRequestBuilders.post(ownPath
                    + "/table-projects/{projectId}/forms/{name}/roll", project, "rat nest.yaml"), "{\"times\":2}")
                    .with(xsrfToken()).cookie(own.cookies())).andReturn();
            assertThat(rolled.getResponse().getStatus()).as(rolled.getResponse().getContentAsString()).isEqualTo(200);
            assertThat(json.readTree(rolled.getResponse().getContentAsString())).extracting(JsonNode::asString)
                    .containsExactly("name: Rat 2", "name: Rat 2");
        }

        @Test
        void isKeptOutOfTheAdminPages_whichItsGameMasterMayOpen() throws Exception {
            assertThat(mvc.perform(MockMvcRequestBuilders.get("/api/admin/sessions").cookie(player.cookies()))
                    .andReturn().getResponse().getStatus()).isEqualTo(403);
            assertThat(mvc.perform(MockMvcRequestBuilders.get("/api/admin/sessions").cookie(gm.cookies()))
                    .andReturn().getResponse().getStatus()).isEqualTo(200);
        }

        /**
         * A change of a sheet comes back as the one who made it sees the sheet: the experience the GM gave and holds
         * back until granted is in the GM's answer, not in the player's.
         */
        @Test
        void getsASheetTheyChangeAsAPlayerSeesIt() throws Exception {
            ParticipantPrincipal gmLogin = gm.principal(Role.GM);
            UUID mapId = board(snapshots, gmLogin, gm.sessionId()).maps().getFirst().id();
            UUID hero = tokenCommands.addToken(gmLogin, gm.sessionId(), mapId, Dtos.addToken(TokenType.PC, "Hero",
                    null, 35, 35, "#ff0000", player.participantId(), null)).token().id();
            sheets.replace(player.principal(Role.PLAYER), gm.sessionId(), hero,
                    Dtos.sheetInput(Map.of(), Map.of("Dodge", 30), null));
            String experience = "/api/sessions/" + gm.sessionId() + "/tokens/" + hero + "/sheet/experience";

            JsonNode gmSkill = skillAfter(json(MockMvcRequestBuilders.put(experience),
                    "{\"skill\":\"Dodge\",\"add\":2}").cookie(gm.cookies()));
            assertThat(gmSkill.get("experience").asInt()).isZero();
            assertThat(gmSkill.get("heldExperience").asInt()).isEqualTo(2);

            JsonNode playerSkill = skillAfter(json(MockMvcRequestBuilders.put(experience),
                    "{\"skill\":\"Dodge\",\"add\":1}").cookie(player.cookies()));
            assertThat(playerSkill.get("experience").asInt()).isEqualTo(1);
            JsonNode held = playerSkill.path("heldExperience");
            assertThat(held.isNull() || held.isMissingNode()).as("nothing held, shown to the player").isTrue();
            assertThat(sheets.get(gmLogin, gm.sessionId(), hero).skills().getFirst().heldExperience()).isEqualTo(2);
        }

        /** The first skill of the sheet the request returns. */
        private JsonNode skillAfter(AbstractMockHttpServletRequestBuilder<?> request) throws Exception {
            MvcResult result = mvc.perform(request.with(xsrfToken())).andReturn();
            assertThat(result.getResponse().getStatus()).as(result.getResponse().getContentAsString()).isEqualTo(200);
            return json.readTree(result.getResponse().getContentAsString()).get("skills").get(0);
        }

        @Test
        void mayDoWhatAnyMemberMay() throws Exception {
            assertThat(mvc.perform(MockMvcRequestBuilders.get("/api/sessions/" + gm.sessionId() + "/board")
                    .cookie(player.cookies())).andReturn().getResponse().getStatus()).isEqualTo(200);
        }

        /**
         * A library picture in the trash is not served to a player, nor put in a download, while the game master (an
         * editor here) still sees it; one in the library they download.
         */
        @Test
        void getsNoLibraryPictureInTheTrash() throws Exception {
            MvcResult uploaded = mvc.perform(MockMvcRequestBuilders.multipart("/api/library/images")
                    .file(new MockMultipartFile("file", "trashed.png", "image/png", png()))
                    .cookie(gm.cookies()).with(xsrfToken())).andReturn();
            assertThat(uploaded.getResponse().getStatus()).isEqualTo(200);
            String id = json.readTree(uploaded.getResponse().getContentAsString()).get("image").get("id")
                    .asString();
            String picture = "/api/library/images/" + id;
            String download = "/api/library/images/download?id=" + id;
            assertThat(status(MockMvcRequestBuilders.get(download).cookie(player.cookies()))).isEqualTo(200);

            assertThat(status(MockMvcRequestBuilders.delete(picture).cookie(gm.cookies()))).isEqualTo(200);

            assertThat(status(MockMvcRequestBuilders.get(picture).cookie(player.cookies()))).isEqualTo(404);
            assertThat(status(MockMvcRequestBuilders.get(download).cookie(player.cookies()))).isEqualTo(404);
            assertThat(status(MockMvcRequestBuilders.get(picture).cookie(gm.cookies()))).isEqualTo(200);
        }

        private int status(AbstractMockHttpServletRequestBuilder<?> request) throws Exception {
            return mvc.perform(request.with(xsrfToken())).andReturn().getResponse().getStatus();
        }

        /** Each route that changes the image library, with a body it would take: only an editor may (a GM here). */
        @TestFactory
        Stream<DynamicTest> isRefusedEveryChangeToTheImageLibrary() {
            String image = "/api/library/images/" + UUID.randomUUID();
            String label = "/api/library/labels/" + UUID.randomUUID();
            String ids = "{\"ids\":[\"" + UUID.randomUUID() + "\"]}";
            Map<String, AbstractMockHttpServletRequestBuilder<?>> changes = Map.ofEntries(
                    Map.entry("upload", MockMvcRequestBuilders.multipart("/api/library/images").file(picture())),
                    Map.entry("rename", json(MockMvcRequestBuilders.patch(image), "{\"name\":\"Orc\"}")),
                    Map.entry("delete", MockMvcRequestBuilders.delete(image)),
                    Map.entry("label", MockMvcRequestBuilders.put(image + "/labels/" + UUID.randomUUID())),
                    Map.entry("unlabel", MockMvcRequestBuilders.delete(image + "/labels/" + UUID.randomUUID())),
                    Map.entry("label several", json(MockMvcRequestBuilders.post("/api/library/images/labels"),
                            "{\"imageIds\":[\"" + UUID.randomUUID() + "\"],\"add\":[],\"remove\":[]}")),
                    Map.entry("label samples", json(MockMvcRequestBuilders.post("/api/library/images/labels"),
                            "{\"imageIds\":[],\"sampleKeys\":[\"cow\"],\"add\":[],\"remove\":[]}")),
                    Map.entry("trash several", json(MockMvcRequestBuilders.post("/api/library/images/trash"), ids)),
                    Map.entry("restore", json(MockMvcRequestBuilders.post("/api/library/images/restore"), ids)),
                    Map.entry("delete for good",
                            json(MockMvcRequestBuilders.post("/api/library/images/delete"), ids)),
                    Map.entry("download the whole library", MockMvcRequestBuilders.get("/api/library/parts")),
                    Map.entry("see the trash",
                            MockMvcRequestBuilders.get("/api/library/images").param("trash", "true")),
                    Map.entry("create a label",
                            json(MockMvcRequestBuilders.post("/api/library/labels"), "{\"name\":\"Orcs\"}")),
                    Map.entry("rename a label",
                            json(MockMvcRequestBuilders.patch(label), "{\"name\":\"Orcs\"}")),
                    Map.entry("delete the unused labels",
                            MockMvcRequestBuilders.delete("/api/library/labels/unused")),
                    Map.entry("delete a label", MockMvcRequestBuilders.delete(label)));
            assertThat(changes).hasSize(16);
            return changes.entrySet().stream().map(change -> DynamicTest.dynamicTest(change.getKey(), () ->
                    assertRefused(change.getValue().cookie(player.cookies()),
                            "Only an admin may change the image library")));
        }
    }

    /**
     * The game master of one campaign on the admin pages of another: everything about that campaign is refused, by
     * the check each route makes (a campaign of their own they could manage).
     */
    @Nested
    @TestInstance(TestInstance.Lifecycle.PER_CLASS)
    class AGameMasterOfAnotherCampaign {

        private static final String OPEN = "Only the campaign's owner or a superadmin can switch to it";
        private static final String DOWNLOAD = "Only the campaign's owner or a superadmin can download it";
        private static final String MANAGE = "Only an admin may manage other campaigns";

        @TestFactory
        Stream<DynamicTest> isRefusedEverythingAboutIt() {
            Login gm = createCampaign();
            record Refused(String name, Function<String, AbstractMockHttpServletRequestBuilder<?>> request,
                           String message) {
            }
            String image = "/images/" + UUID.randomUUID();
            List<Refused> routes = List.of(
                    new Refused("delete", MockMvcRequestBuilders::delete,
                            "Only the campaign's owner or an admin can delete it"),
                    new Refused("enter", path -> MockMvcRequestBuilders.post(path + "/enter"), OPEN),
                    new Refused("export", path -> MockMvcRequestBuilders.get(path + "/export"), DOWNLOAD),
                    new Refused("give", path -> json(MockMvcRequestBuilders.put(path + "/owner"),
                            "{\"userId\":\"" + UUID.randomUUID() + "\"}"), "Only an admin can do that"),
                    new Refused("who to give it to", path -> MockMvcRequestBuilders.get(path + "/new-owners"),
                            "Only an admin can do that"),
                    new Refused("rename", path -> json(MockMvcRequestBuilders.put(path + "/name"),
                            "{\"name\":\"Taken over\"}"), "Only an admin can do that"),
                    new Refused("images", path -> MockMvcRequestBuilders.get(path + "/images"), MANAGE),
                    new Refused("import images", path -> MockMvcRequestBuilders.multipart(path + "/images/import")
                            .file(new MockMultipartFile("file", "images.zip", "application/zip", new byte[]{1})),
                            MANAGE),
                    new Refused("rename an image", path -> json(MockMvcRequestBuilders.patch(path + image),
                            "{\"name\":\"Orc\"}"), MANAGE),
                    new Refused("an image's data", path -> MockMvcRequestBuilders.get(path + image + "/data"),
                            MANAGE),
                    new Refused("delete an image", path -> MockMvcRequestBuilders.delete(path + image), MANAGE),
                    new Refused("make an image smaller", path -> MockMvcRequestBuilders.multipart(path + image + "/smaller")
                            .file(new MockMultipartFile("file", "a.png", "image/png", new byte[]{1})), MANAGE),
                    new Refused("put an original back", path -> MockMvcRequestBuilders.post(path + image + "/original/"
                            + UUID.randomUUID()), MANAGE),
                    new Refused("merge duplicates",
                            path -> MockMvcRequestBuilders.post(path + "/images/merge-duplicates"), MANAGE));
            return routes.stream().map(route -> DynamicTest.dynamicTest(route.name(), () -> {
                Login other = createCampaign();
                String path = "/api/admin/sessions/" + other.sessionId();

                assertRefused(route.request().apply(path).cookie(gm.cookies()), route.message());

                assertThat(mvc.perform(MockMvcRequestBuilders.get(path + "/images").cookie(other.cookies()))
                        .andReturn().getResponse().getStatus()).as("still there, theirs").isEqualTo(200);
            }));
        }
    }

    /**
     * A change to a campaign with its id spelled otherwise than as it is written (a space before it, here), which Spring
     * would read as the same id but which would skip the campaign's turn: not found. With a letter escaped it is
     * refused before anything else (see RequestBodyLimit). In capitals it is the same id to the turn too, and goes
     * through.
     */
    @Test
    void aCampaignsIdSpelledOtherwiseIsNotFound() throws Exception {
        Login gm = createCampaign();
        String id = gm.sessionId().toString();
        String escaped = "%" + Integer.toHexString(id.charAt(0)) + id.substring(1);

        MvcResult refused = mvc.perform(json(MockMvcRequestBuilders.put(URI.create("/api/sessions/%20" + id
                + "/name")), "{\"name\":\"Spaced\"}").with(xsrfToken()).cookie(gm.cookies())).andReturn();
        assertThat(refused.getResponse().getStatus()).isEqualTo(404);
        assertThat(refused.getResponse().getContentAsString()).contains("Session not found");
        MvcResult escapedRefused = mvc.perform(json(MockMvcRequestBuilders.put(URI.create("/api/sessions/" + escaped
                + "/name")), "{\"name\":\"Escaped\"}").with(xsrfToken()).cookie(gm.cookies())).andReturn();
        assertThat(escapedRefused.getResponse().getStatus()).isEqualTo(400);
        assertThat(escapedRefused.getResponse().getContentAsString()).contains("is not to be escaped");

        MvcResult renamed = mvc.perform(json(MockMvcRequestBuilders.put("/api/sessions/"
                + id.toUpperCase(Locale.ROOT) + "/name"), "{\"name\":\"Capitals\"}").with(xsrfToken())
                .cookie(gm.cookies()))
                .andReturn();
        assertThat(renamed.getResponse().getStatus()).isEqualTo(200);
        assertThat(renamed.getResponse().getContentAsString()).contains("Capitals");
    }

    /** The request with a JSON body. */
    private static AbstractMockHttpServletRequestBuilder<?> json(AbstractMockHttpServletRequestBuilder<?> request,
                                                                 String body) {
        return request.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    /** A small PNG picture, for an upload that is taken. */
    private static byte[] png() throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", out);
        return out.toByteArray();
    }

    /** A picture to upload; not read, as the upload is refused first. */
    private static MockMultipartFile picture() {
        return new MockMultipartFile("file", "orc.png", "image/png", new byte[]{1});
    }

    /** Sends the request, with a CSRF token, and expects it refused with 403 and the message. */
    private void assertRefused(AbstractMockHttpServletRequestBuilder<?> request, String message) throws Exception {
        MvcResult result = mvc.perform(request.with(xsrfToken())).andReturn();
        assertThat(result.getResponse().getStatus()).as(result.getResponse().getContentAsString()).isEqualTo(403);
        assertThat(result.getResponse().getContentAsString()).contains(message);
    }

    /** The game master's login of a new campaign, made as a browser makes it. */
    private Login createCampaign() {
        try {
            MvcResult created = mvc.perform(MockMvcRequestBuilders.post("/api/sessions").with(xsrfToken())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"sessionName\":\"Routes\",\"displayName\":\"Morgan\"}"))
                    .andReturn();
            assertThat(created.getResponse().getStatus()).isEqualTo(200);
            JsonNode info = json.readTree(created.getResponse().getContentAsString());
            return new Login(created.getResponse().getCookies(), UUID.fromString(info.get("sessionId").asString()),
                    info.get("joinCode").asString(), UUID.fromString(info.get("participantId").asString()));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * A request for the route, with no body (an empty multipart one for an upload): a new id for each path variable
     * (so nothing that is there is changed), the campaign's join code for an invite, and a CSRF token as the app sends.
     */
    private static AbstractMockHttpServletRequestBuilder<?> request(Route route, String joinCode) {
        return request(route, joinCode, route.upload());
    }

    /** As {@link #request(Route, String)}, with a multipart body or none, whether the route takes an upload or not. */
    private static AbstractMockHttpServletRequestBuilder<?> request(Route route, String joinCode, boolean multipart) {
        Matcher variables = VARIABLE.matcher(route.path());
        StringBuilder uri = new StringBuilder();
        while (variables.find()) {
            String value = variables.group(1).equals("joinCode") ? joinCode : UUID.randomUUID().toString();
            variables.appendReplacement(uri, value);
        }
        variables.appendTail(uri);
        HttpMethod method = HttpMethod.valueOf(route.method());
        AbstractMockHttpServletRequestBuilder<?> request = multipart
                ? MockMvcRequestBuilders.multipart(method, uri.toString())
                : MockMvcRequestBuilders.request(method, uri.toString());
        return request.with(xsrfToken());
    }

    private static void assertReached(Route route, MvcResult result) {
        assertThat(result.getResponse().getStatus()).as(route.name()).isNotEqualTo(405);
        assertThat(result.getHandler()).as(route.name())
                .isInstanceOfSatisfying(HandlerMethod.class, reached ->
                        assertThat(reached.getMethod()).isEqualTo(route.handler().getMethod()));
    }
}
