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
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import se.eris.rrpg.remoterpg.TestcontainersConfiguration;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.service.Users;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;

/**
 * Every route of the API's controllers, through Spring MVC and its security as a browser meets them: each one still
 * reaches its handler (a route lost, or mapped to another method, fails here and not only in the end-to-end tests),
 * and each one but those open to everybody wants a login. The routes are read from Spring's mapping, so a new endpoint
 * is covered at once, and listed here, so one that goes missing fails.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class RoutesHttpTests {

    /** Every route of the API, as "METHOD path". */
    private static final List<String> ROUTES = List.of(
            "DELETE /api/admin/sessions/{sessionId}",
            "GET /api/admin/sessions",
            "GET /api/admin/sessions/{sessionId}/export",
            "GET /api/admin/sessions/{sessionId}/images",
            "GET /api/admin/sessions/{sessionId}/images/{imageId}/data",
            "PATCH /api/admin/sessions/{sessionId}/images/{imageId}",
            "POST /api/admin/sessions/import",
            "POST /api/admin/sessions/{sessionId}/enter",
            "POST /api/admin/sessions/{sessionId}/images/import",
            "PUT /api/admin/sessions/{sessionId}/owner",

            "GET /api/admin/users",
            "PATCH /api/admin/users/{userId}",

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
            "GET /api/library/labels",
            "PATCH /api/library/images/{imageId}",
            "PATCH /api/library/labels/{labelId}",
            "POST /api/library/images",
            "POST /api/library/labels",
            "PUT /api/library/images/{imageId}/labels/{labelId}",

            "GET /api/me",
            "GET /api/me/logins",
            "POST /api/logout",
            "POST /api/me/logins/{participantId}",
            "PUT /api/me/display-name",

            "GET /api/sessions/invite/{joinCode}",
            "POST /api/sessions",
            "POST /api/sessions/join",

            "DELETE /api/sessions/{sessionId}/floor-textures/{imageId}",
            "DELETE /api/sessions/{sessionId}/maps/{mapId}/image",
            "GET /api/sessions/{sessionId}/board",
            "GET /api/sessions/{sessionId}/images",
            "GET /api/sessions/{sessionId}/images/{imageId}",
            "GET /api/sessions/{sessionId}/maps/{mapId}/export",
            "GET /api/sessions/{sessionId}/maps/{mapId}/preview",
            "GET /api/sessions/{sessionId}/maps/{mapId}/vtt/export",
            "GET /api/sessions/{sessionId}/participants/{participantId}/rejoin-key",
            "GET /api/sessions/{sessionId}/sheet-layout/others",
            "GET /api/sessions/{sessionId}/sheets",
            "GET /api/sessions/{sessionId}/stats",
            "GET /api/sessions/{sessionId}/tokens/{tokenId}/sheet",
            "POST /api/sessions/{sessionId}/experience/grant",
            "POST /api/sessions/{sessionId}/images",
            "POST /api/sessions/{sessionId}/images/floor-texture",
            "POST /api/sessions/{sessionId}/images/from-library",
            "POST /api/sessions/{sessionId}/join-code",
            "POST /api/sessions/{sessionId}/maps/import",
            "POST /api/sessions/{sessionId}/maps/{mapId}/objects/import",
            "POST /api/sessions/{sessionId}/maps/{mapId}/vtt/import",
            "POST /api/sessions/{sessionId}/members",
            "PUT /api/sessions/{sessionId}/gear",
            "PUT /api/sessions/{sessionId}/hit-points",
            "PUT /api/sessions/{sessionId}/maps/{mapId}/image",
            "PUT /api/sessions/{sessionId}/name",
            "PUT /api/sessions/{sessionId}/sheet-layout",
            "PUT /api/sessions/{sessionId}/skills",
            "PUT /api/sessions/{sessionId}/states",
            "PUT /api/sessions/{sessionId}/stats",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet/experience",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet/gear",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet/hp",
            "PUT /api/sessions/{sessionId}/tokens/{tokenId}/sheet/stat-modifier");

    /**
     * The routes anybody may use without a login (see SecurityConfig, the sign-in gate being off): creating, importing
     * and joining a campaign, an invite's campaign, the browser's logins, and signing in.
     */
    private static final Set<String> OPEN = Set.of(
            "POST /api/sessions",
            "POST /api/admin/sessions/import",
            "POST /api/sessions/join",
            "GET /api/sessions/invite/{joinCode}",
            "GET /api/me/logins",
            "GET /api/auth/status",
            "POST /api/auth/link",
            "POST /api/auth/sign-out",
            "POST /api/auth/telegram",
            "POST /api/auth/telegram/start");

    private static final Pattern VARIABLE = Pattern.compile("\\{(\\w+)(:[^}]*)?}");

    @Autowired
    MockMvc mvc;
    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mapping;
    @Autowired
    Users users;
    @Autowired
    AppUserRepository appUsers;

    private final ObjectMapper json = new ObjectMapper();
    /** A server administrator's Google sign-in, which every URL rule lets through. */
    private OAuth2AuthenticationToken admin;

    /** A route: its method and path, the handler it should reach, and whether it takes a file upload. */
    private record Route(String method, String path, HandlerMethod handler, boolean upload) {

        String name() {
            return method + " " + path;
        }
    }

    /** A browser logged in to a campaign: its cookies, the campaign, and a join code of it. */
    private record Login(Cookie[] cookies, UUID sessionId, String joinCode) {
    }

    @BeforeAll
    void signInAnAdmin() {
        String subject = UUID.randomUUID().toString();
        String email = "routes-" + subject + "@example.com";
        Users.Account account = Users.Account.google(subject, email, true, "Route Admin");
        users.signedIn(account);
        AppUser user = users.userOf(account).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        user.setAdmin(true);
        appUsers.save(user);
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", subject, "email", email, "email_verified", true, "name", "Route Admin"), "sub");
        admin = new OAuth2AuthenticationToken(google, List.of(), "google");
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
        assertThat(ROUTES).hasSize(99).containsAll(OPEN);
    }

    @Test
    void everyMappingNamesItsMethods() {
        assertThat(mapping.getHandlerMethods().entrySet()).filteredOn(entry ->
                        entry.getValue().getBeanType().getPackageName().startsWith("se.eris.rrpg.remoterpg"))
                .allSatisfy(entry -> assertThat(entry.getKey().getMethodsCondition().getMethods()).isNotEmpty());
    }

    /** As a game master of a campaign and a server administrator: no URL rule stands in the way. */
    @TestFactory
    Stream<DynamicTest> everyRouteReachesItsHandler() {
        return routes().stream().map(route -> DynamicTest.dynamicTest(route.name(), () -> {
            Login gm = createCampaign();
            MvcResult result = mvc.perform(request(route, gm.joinCode()).cookie(gm.cookies())
                    .with(authentication(admin))).andReturn();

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

    @Nested
    @TestInstance(TestInstance.Lifecycle.PER_CLASS)
    class APlayer {

        private Login gm;
        private Login player;

        @BeforeAll
        void join() throws Exception {
            gm = createCampaign();
            MvcResult joined = mvc.perform(MockMvcRequestBuilders.post("/api/sessions/join").with(csrf())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"joinCode\":\"" + gm.joinCode() + "\",\"displayName\":\"Pat\"}"))
                    .andReturn();
            assertThat(joined.getResponse().getStatus()).isEqualTo(200);
            player = new Login(joined.getResponse().getCookies(), gm.sessionId(), gm.joinCode());
        }

        @Test
        void isRefusedWhatOnlyTheGameMasterMayDo() throws Exception {
            String newJoinCode = "/api/sessions/" + gm.sessionId() + "/join-code";

            MvcResult refused = mvc.perform(MockMvcRequestBuilders.post(newJoinCode).with(csrf())
                    .cookie(player.cookies())).andReturn();
            assertThat(refused.getResponse().getStatus()).isEqualTo(403);
            assertThat(refused.getResponse().getContentAsString()).contains("Only the game master can do that");

            assertThat(mvc.perform(MockMvcRequestBuilders.post(newJoinCode).with(csrf()).cookie(gm.cookies()))
                    .andReturn().getResponse().getStatus()).isEqualTo(200);
        }

        @Test
        void isKeptOutOfTheAdminPages_whichItsGameMasterMayOpen() throws Exception {
            assertThat(mvc.perform(MockMvcRequestBuilders.get("/api/admin/sessions").cookie(player.cookies()))
                    .andReturn().getResponse().getStatus()).isEqualTo(403);
            assertThat(mvc.perform(MockMvcRequestBuilders.get("/api/admin/sessions").cookie(gm.cookies()))
                    .andReturn().getResponse().getStatus()).isEqualTo(200);
        }

        @Test
        void mayDoWhatAnyMemberMay() throws Exception {
            assertThat(mvc.perform(MockMvcRequestBuilders.get("/api/sessions/" + gm.sessionId() + "/board")
                    .cookie(player.cookies())).andReturn().getResponse().getStatus()).isEqualTo(200);
        }
    }

    /** The game master's login of a new campaign, made as a browser makes it. */
    private Login createCampaign() {
        try {
            MvcResult created = mvc.perform(MockMvcRequestBuilders.post("/api/sessions").with(csrf())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"sessionName\":\"Routes\",\"displayName\":\"Morgan\"}"))
                    .andReturn();
            assertThat(created.getResponse().getStatus()).isEqualTo(200);
            JsonNode info = json.readTree(created.getResponse().getContentAsString());
            return new Login(created.getResponse().getCookies(), UUID.fromString(info.get("sessionId").asString()),
                    info.get("joinCode").asString());
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * A request for the route, with no body: a new id for each path variable (so nothing that is there is changed),
     * the campaign's join code for an invite, and a CSRF token as the app sends.
     */
    private static AbstractMockHttpServletRequestBuilder<?> request(Route route, String joinCode) {
        Matcher variables = VARIABLE.matcher(route.path());
        StringBuilder uri = new StringBuilder();
        while (variables.find()) {
            String value = variables.group(1).equals("joinCode") ? joinCode : UUID.randomUUID().toString();
            variables.appendReplacement(uri, value);
        }
        variables.appendTail(uri);
        HttpMethod method = HttpMethod.valueOf(route.method());
        AbstractMockHttpServletRequestBuilder<?> request = route.upload()
                ? MockMvcRequestBuilders.multipart(method, uri.toString())
                : MockMvcRequestBuilders.request(method, uri.toString());
        return request.with(csrf());
    }

    private static void assertReached(Route route, MvcResult result) {
        assertThat(result.getResponse().getStatus()).as(route.name()).isNotEqualTo(405);
        assertThat(result.getHandler()).as(route.name())
                .isInstanceOfSatisfying(HandlerMethod.class, reached ->
                        assertThat(reached.getMethod()).isEqualTo(route.handler().getMethod()));
    }
}
