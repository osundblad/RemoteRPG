package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.BrokerMessageRecorder;
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CampaignSkillDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.dto.SheetLayoutRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectReader;
import tools.jackson.databind.json.JsonMapper;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.awaitility.Awaitility.await;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static se.eris.rrpg.remoterpg.MockMvcCsrf.xsrfToken;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The routes that change a campaign, each with a request that succeeds, through Spring MVC and its security as a
 * browser sends them: each one answers 2xx and sends the change to the campaign's other tabs, as the event its route
 * should send, on the game master's topic (a controller that no longer publishes its change, so that the other tabs
 * keep showing what was, fails here). The routes that change no campaign (the image library, a project's forms and its
 * download) are run to success too, and send the campaign nothing.
 * <p>
 * The services' tests say what each change does; these say that the controllers send it. Not here: what only a server
 * admin may do with the sign-in gate on (giving a campaign to a user, entering it), as this context has the gate off,
 * and importing objects or a VTT file onto a map, which want files of their own.
 */
@Tag(TestTags.SLOW)
@ApplicationTest
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class ControllerEventsHttpTests {

    /** The table the derived value of {@link #rollingOnTables} rolls on, a range table of one row. */
    private static final String BONUS = """
            {table: {name: 'bonus', type: 'range', value: '$value', entries: [{range: '*-*', result: '%s'}]}}""";

    @Autowired
    MockMvc mvc;
    @Autowired
    BrokerMessageRecorder broker;
    @Autowired
    JsonMapper json;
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
    ImageService images;
    @Autowired
    MapService maps;
    @Autowired
    UndoService undo;

    /** The undo ids of the picture changes the GM puts back. */
    private static final UUID PICTURE_UNDO = UUID.randomUUID();
    private static final UUID REMOVAL_UNDO = UUID.randomUUID();

    /** A server administrator's Google sign-in. */
    private SignedIn admin;
    /** Reads an event as sent, which leaves out what is never sent ({@code playersKnew}). */
    private ObjectReader eventReader;

    /**
     * A new campaign, made over HTTP: a tag of its own for names, its game master's browser (cookies), the GM, its
     * first map, the stat a sheet has, a PC with a sheet (Dodge 30 with 2 experience held, 12 HP, the stat at 12), and
     * a background picture. {@code project} is the table project its derived value rolls on, or null.
     */
    private record Campaign(String tag, Cookie[] cookies, ParticipantPrincipal gm, UUID mapId, UUID statId, UUID hero,
                            UUID image, UUID project) {

        UUID sessionId() {
            return gm.sessionId();
        }

        /** The campaign's path of the API, then the rest. */
        String path(String rest) {
            return "/api/sessions/" + sessionId() + rest;
        }

        /** The path of the PC's sheet, then the rest. */
        String sheet(String rest) {
            return path("/tokens/" + hero + "/sheet" + rest);
        }

        /** The path of the table project, then the rest. */
        String project(String rest) {
            return "/api/generator/projects/" + project + rest;
        }

        /** The request as the campaign's game master's browser sends it. */
        AbstractMockHttpServletRequestBuilder<?> asGm(AbstractMockHttpServletRequestBuilder<?> request) {
            return request.cookie(cookies);
        }
    }

    /** A user signed in with Google, and their sign-in as a request carries it. */
    private record SignedIn(AppUser user, OAuth2AuthenticationToken token) {
    }

    /** The request of a route in a campaign, made before what it sends is watched; may make what it needs first. */
    @FunctionalInterface
    private interface Request {
        AbstractMockHttpServletRequestBuilder<?> in(Campaign campaign) throws Exception;
    }

    /** What the event the request sent says, with the campaign and the response's body. */
    @FunctionalInterface
    private interface Check {
        void on(BoardEvent event, Campaign campaign, String response) throws Exception;
    }

    /** A route's request that succeeds, the type of the event it sends the game master, and what that says. */
    private record Case(String name, Request request, EventType type, Check check) {
    }

    @BeforeAll
    void signInAnAdmin() {
        admin = signIn("Keeper " + tag(), true);
        eventReader = json.readerFor(BoardEvent.class).without(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES);
    }

    /** Each change of a campaign by its game master: done (2xx) and sent to the GM's topic as its event. */
    @TestFactory
    Stream<DynamicTest> everyChangeOfACampaignIsSentToItsGameMaster() {
        List<Case> cases = List.of(
                new Case("rename the campaign", c -> json(MockMvcRequestBuilders.put(c.path("/name")),
                        Map.of("name", "Renamed " + c.tag())), EventType.SESSION_RENAMED,
                        (event, c, _) -> assertThat(event.sessionName()).isEqualTo("Renamed " + c.tag())),
                new Case("rename from the home page", c -> json(MockMvcRequestBuilders.put("/api/me/logins/"
                        + c.gm().participantId() + "/campaign/name"), Map.of("name", "At home " + c.tag())),
                        EventType.SESSION_RENAMED,
                        (event, c, _) -> assertThat(event.sessionName()).isEqualTo("At home " + c.tag())),
                new Case("add a member", c -> {
                    signIn("Member " + c.tag(), false);
                    return json(MockMvcRequestBuilders.post(c.path("/members")), Map.of("email", email(c.tag())));
                }, EventType.PARTICIPANT_UPDATED, (event, c, _) -> {
                    assertThat(event.participant().displayName()).isEqualTo("Member " + c.tag());
                    assertThat(event.participant().role()).isEqualTo(Role.PLAYER);
                    assertThat(event.participant().account()).isTrue();
                }),
                new Case("states", c -> json(MockMvcRequestBuilders.put(c.path("/states")), Map.of("states",
                        List.of(new CampaignStateDto(null, "Dazed", "stunned", true, false)))),
                        EventType.STATES_CHANGED, (event, _, _) -> assertThat(event.states())
                        .extracting(CampaignStateDto::name, CampaignStateDto::icon, CampaignStateDto::mayAct)
                        .containsExactly(tuple("Dazed", "stunned", false))),
                new Case("hit points", c -> {
                    HitPointsDto now = board(snapshots, c.gm(), c.sessionId()).hitPoints();
                    return json(MockMvcRequestBuilders.put(c.path("/hit-points")), new HitPointsDto(!now.enabled(),
                            now.totalHpUsed(), now.hitLocationsUsed(), now.tables(), now.locationsReduceTotal(),
                            now.armorEnabled(), now.hitRollsInLog()));
                }, EventType.HIT_POINTS_CHANGED, (event, c, _) -> assertThat(event.hitPoints())
                        .isEqualTo(board(snapshots, c.gm(), c.sessionId()).hitPoints())),
                new Case("copy hit location tables", c -> json(MockMvcRequestBuilders.post(
                        c.path("/hit-points/tables")), Map.of("tables", List.of(hitTable("Beast")))),
                        EventType.HIT_POINTS_CHANGED,
                        (event, c, response) -> {
                            assertThat(event.hitPoints()).isEqualTo(board(snapshots, c.gm(), c.sessionId())
                                    .hitPoints());
                            assertThat(event.hitPoints().tables()).extracting(HitLocationTableDto::name)
                                    .containsExactly("Humanoid", "Beast");
                            JsonNode added = json.readTree(response);
                            assertThat(added.get("added")).extracting(JsonNode::asString).containsExactly("Beast");
                            assertThat(added.get("full")).isEmpty();
                            assertThat(added.get("hitPoints").get("tables")).hasSize(2);
                        }),
                new Case("creatures with the tables they hit on", c -> json(MockMvcRequestBuilders.put(
                        c.path("/creatures")), Map.of("saved", List.of(beast()), "removed", List.of(),
                        "hitLocationTables", List.of(hitTable("Beast")))), EventType.HIT_POINTS_CHANGED,
                        (event, _, response) -> {
                            assertThat(event.hitPoints().tables()).extracting(HitLocationTableDto::name)
                                    .containsExactly("Humanoid", "Beast");
                            assertThat(json.readTree(response)).extracting(node -> node.get("name").asString())
                                    .containsExactly("Beast");
                        }),
                new Case("stats", c -> {
                    List<CampaignStatDto> stats = new ArrayList<>(board(snapshots, c.gm(), c.sessionId()).stats());
                    stats.add(new CampaignStatDto(null, "Luck", "LCK"));
                    return json(MockMvcRequestBuilders.put(c.path("/stats")),
                            Dtos.updateCampaignStats(stats, null, List.of(), List.of()));
                }, EventType.STATS_CHANGED, (event, c, _) -> assertThat(event.stats())
                        .extracting(CampaignStatDto::abbreviation).contains("LCK")
                        .hasSize(board(snapshots, c.gm(), c.sessionId()).stats().size())),
                new Case("skills", c -> json(MockMvcRequestBuilders.put(c.path("/skills")), Map.of("skills",
                        List.of(new CampaignSkillDto(null, "Climb", false), new CampaignSkillDto(null, "Swim", false)),
                        "trackExperience", true)), EventType.SKILLS_CHANGED, (event, _, _) -> {
                    assertThat(event.skills()).extracting(CampaignSkillDto::name).containsExactly("Climb", "Swim");
                    assertThat(event.trackExperience()).isTrue();
                }),
                new Case("sheet layout", c -> json(MockMvcRequestBuilders.put(c.path("/sheet-layout")),
                        new SheetLayoutRequest(layout(), null)), EventType.SHEET_LAYOUT_CHANGED, (event, _, _) -> {
                    assertThat(event.sheetLayout()).isEqualTo(layout());
                    assertThat(event.sheetPanelLayout()).isNull();
                }),
                new Case("gear", c -> json(MockMvcRequestBuilders.put(c.path("/gear")),
                        Map.of("gear", List.of(new GearDto(null, "Rope", null, null, null, null)))),
                        EventType.GEAR_CHANGED,
                        (event, _, _) -> assertThat(event.gear()).extracting(GearDto::name).containsExactly("Rope")),
                new Case("resources", c -> json(MockMvcRequestBuilders.put(c.path("/resources")),
                        Map.of("resources", List.of(Map.of("name", "Luck", "max", 3)),
                                "rests", List.of(Map.of("name", "Rest")))), EventType.RESOURCES_CHANGED,
                        (event, _, _) -> assertThat(event.resources()).extracting(Resource::name)
                                .containsExactly("Luck")),
                new Case("upload a sheet", c -> json(MockMvcRequestBuilders.put(c.sheet("")),
                        Dtos.sheetInput(Map.of(), Map.of("Climb", 40), null)), EventType.SHEET_CHANGED,
                        (event, c, _) -> assertThat(heroSheet(event, c).skills())
                                .extracting(CharacterSheetDto.Skill::name, CharacterSheetDto.Skill::value)
                                .containsExactly(tuple("Climb", 40))),
                new Case("current HP", c -> json(MockMvcRequestBuilders.put(c.sheet("/hp")), Map.of("current", 5)),
                        EventType.SHEET_CHANGED,
                        (event, c, _) -> assertThat(heroSheet(event, c).total().current()).isEqualTo(5)),
                new Case("experience", c -> json(MockMvcRequestBuilders.put(c.sheet("/experience")),
                        Map.of("skill", "Dodge", "add", 3)), EventType.SHEET_CHANGED,
                        (event, c, _) -> assertThat(dodge(heroSheet(event, c)).heldExperience()).isEqualTo(5)),
                new Case("a stat's modifier", c -> json(MockMvcRequestBuilders.put(c.sheet("/stat-modifier")),
                        Map.of("statId", c.statId(), "modifier", -4)), EventType.SHEET_CHANGED,
                        (event, c, _) -> assertThat(heroSheet(event, c).stats())
                                .filteredOn(stat -> stat.statId().equals(c.statId()))
                                .singleElement().extracting(CharacterSheetDto.StatValue::modifier).isEqualTo(-4)),
                new Case("gear on a sheet", c -> json(MockMvcRequestBuilders.put(c.sheet("/gear")),
                        Map.of("add", List.of(new GearDto(null, "Lantern", null, null, null, null)))),
                        EventType.SHEET_CHANGED, (event, c, _) -> assertThat(heroSheet(event, c).gear())
                        .extracting(GearDto::name).containsExactly("Lantern")),
                new Case("grant the held experience",
                        c -> MockMvcRequestBuilders.post(c.path("/experience/grant")), EventType.SHEET_CHANGED,
                        (event, c, response) -> {
                            assertThat(response).isEqualTo("1");
                            assertThat(dodge(heroSheet(event, c)).experience()).isEqualTo(2);
                            assertThat(dodge(heroSheet(event, c)).heldExperience()).as("none held").isNull();
                        }),
                new Case("the map's picture", c -> json(MockMvcRequestBuilders.put(c.path("/maps/" + c.mapId()
                                + "/image")), Map.of("imageId", c.image(), "width", 1400, "height", 1050)),
                        EventType.MAP_UPDATED, (event, c, _) -> {
                    assertThat(event.map().id()).isEqualTo(c.mapId());
                    assertThat(event.map().mapImageId()).isEqualTo(c.image());
                }),
                new Case("no picture on the map", c -> {
                    maps.setImage(c.gm(), c.sessionId(), c.mapId(), c.image(), 1400, 1050);
                    return MockMvcRequestBuilders.delete(c.path("/maps/" + c.mapId() + "/image"));
                }, EventType.MAP_UPDATED, (event, c, _) -> {
                    assertThat(event.map().id()).isEqualTo(c.mapId());
                    assertThat(event.map().mapImageId()).isNull();
                }),
                new Case("the map's picture, which the GM can put back", c -> json(MockMvcRequestBuilders.put(
                                c.path("/maps/" + c.mapId() + "/image")), Map.of("imageId", c.image(), "width", 1400,
                                "height", 1050, "undoId", PICTURE_UNDO)),
                        EventType.MAP_UPDATED, (event, c, _) -> {
                    assertThat(event.map().mapImageId()).isEqualTo(c.image());
                    BoardEvent back = undo.restore(c.gm(), c.sessionId(), new RestoreCommand(PICTURE_UNDO)).getLast();
                    assertThat(back.map().mapImageId()).isNull();
                    assertThat(back.map().worldWidth()).isEqualTo(2100);
                }),
                new Case("no picture on the map, which the GM can put back", c -> {
                    maps.setImage(c.gm(), c.sessionId(), c.mapId(), c.image(), 1400, 1050);
                    return MockMvcRequestBuilders.delete(c.path("/maps/" + c.mapId() + "/image"))
                            .param("undoId", REMOVAL_UNDO.toString());
                }, EventType.MAP_UPDATED, (event, c, _) -> {
                    assertThat(event.map().mapImageId()).isNull();
                    BoardEvent back = undo.restore(c.gm(), c.sessionId(), new RestoreCommand(REMOVAL_UNDO)).getLast();
                    assertThat(back.map().mapImageId()).isEqualTo(c.image());
                }),
                new Case("import a map", c -> {
                    MvcResult exported = ok(c.asGm(MockMvcRequestBuilders.get(c.path("/maps/" + c.mapId()
                            + "/export"))));
                    return MockMvcRequestBuilders.multipart(c.path("/maps/import")).file(new MockMultipartFile(
                            "file", "map.zip", "application/zip", exported.getResponse().getContentAsByteArray()));
                }, EventType.MAP_IMPORTED, (event, c, response) -> {
                    assertThat(event.mapId()).hasToString(json.readTree(response).get("mapId").asString())
                            .isNotEqualTo(c.mapId());
                    assertThat(event.map().id()).isEqualTo(event.mapId());
                }));
        return cases.stream().map(change -> DynamicTest.dynamicTest(change.name(),
                () -> assertSent(change, campaign(false))));
    }

    /**
     * Each change of a table project, by a game master whose campaign's derived value rolls on its tables: the PC's
     * sheet is sent again with what the value is now.
     */
    @TestFactory
    Stream<DynamicTest> aChangeOfTheTablesSendsTheSheetsThatRollOnThem() {
        List<Case> cases = List.of(
                new Case("upload a table", c -> MockMvcRequestBuilders.multipart(c.project("/tables/upload"))
                        .file(new MockMultipartFile("files", "bonus.json5", "application/octet-stream",
                                BONUS.formatted("3").getBytes(StandardCharsets.UTF_8)))
                        .param("replace", "true"), EventType.SHEET_CHANGED,
                        (event, c, _) -> assertThat(bonus(heroSheet(event, c)).value()).isEqualTo("3")),
                new Case("save a table", c -> json(MockMvcRequestBuilders.put(c.project("/tables/bonus")),
                        Map.of("name", "bonus", "type", "range", "value", "$value",
                                "entries", List.of(Map.of("range", "*-*", "result", "2")))),
                        EventType.SHEET_CHANGED,
                        (event, c, _) -> assertThat(bonus(heroSheet(event, c)).value()).isEqualTo("2")),
                new Case("add sample tables", c -> {
                    String set = json.readTree(ok(c.asGm(MockMvcRequestBuilders.get("/api/generator/samples")))
                            .getResponse().getContentAsString()).get(0).get("name").asString();
                    return json(MockMvcRequestBuilders.post(c.project("/samples")), Map.of("name", set));
                }, EventType.SHEET_CHANGED,
                        (event, c, _) -> assertThat(bonus(heroSheet(event, c)).value()).isEqualTo("1")),
                new Case("delete a table", c -> MockMvcRequestBuilders.delete(c.project("/tables/bonus")),
                        EventType.SHEET_CHANGED, (event, c, _) -> assertThat(bonus(heroSheet(event, c)).error())
                        .contains("bonus")),
                new Case("delete the project", c -> MockMvcRequestBuilders.delete(c.project("")),
                        EventType.SHEET_CHANGED, (event, c, _) -> assertThat(bonus(heroSheet(event, c)).error())
                        .isEqualTo("The tables project is gone")));
        return cases.stream().map(change -> DynamicTest.dynamicTest(change.name(),
                () -> assertSent(change, campaign(true))));
    }

    /**
     * Copying a hit location table of a name the campaign has, on its own or with creatures, changes no campaign: done,
     * nothing added, and nothing sent.
     */
    @Test
    void aHitLocationTableTheCampaignHasIsCopied_sendingNothing() throws Exception {
        Campaign c = campaign(false);
        try (BrokerMessageRecorder.Watch gmTopic = broker.watch(BoardEventPublisher.gmTopic(c.sessionId()))) {
            JsonNode added = body(ok(c.asGm(json(MockMvcRequestBuilders.post(c.path("/hit-points/tables")),
                    Map.of("tables", List.of(hitTable(" humanoid ")))))));
            JsonNode library = body(ok(c.asGm(json(MockMvcRequestBuilders.put(c.path("/creatures")),
                    Map.of("saved", List.of(beast()), "hitLocationTables", List.of(hitTable("HUMANOID")))))));

            assertThat(added.get("added")).isEmpty();
            assertThat(added.get("full")).isEmpty();
            assertThat(added.get("hitPoints").get("tables")).hasSize(1);
            assertThat(library).hasSize(1);
            assertThat(gmTopic.payloads()).isEmpty();
        }
    }

    /** Deleting a form and downloading the tables change no campaign: done, and nothing sent. */
    @Test
    void aProjectsFormIsDeletedAndItsTablesDownloaded_sendingNothing() throws Exception {
        Campaign c = campaign(true);
        ok(c.asGm(json(MockMvcRequestBuilders.post(c.project("/forms")),
                Map.of("name", "orc.yaml", "content", "type: NPC\nname: Orc"))));

        try (BrokerMessageRecorder.Watch gmTopic = broker.watch(BoardEventPublisher.gmTopic(c.sessionId()))) {
            ok(c.asGm(MockMvcRequestBuilders.delete(c.project("/forms/orc.yaml"))));
            assertThat(mvc.perform(c.asGm(MockMvcRequestBuilders.get(c.project("/forms/orc.yaml")))).andReturn()
                    .getResponse().getStatus()).as("deleted").isEqualTo(404);

            MvcResult download = ok(c.asGm(MockMvcRequestBuilders.get(c.project("/download"))));
            assertThat(download.getResponse().getHeader("Content-Disposition")).contains(".tables.zip");
            assertThat(zipEntries(download.getResponse().getContentAsByteArray()))
                    .singleElement().asString().contains("bonus");

            assertThat(gmTopic.payloads()).isEmpty();
        }
    }

    /**
     * The image library belongs to no campaign: an upload, a label made, renamed and put on and taken off an image, and
     * the image renamed, each done, and found so, with nothing sent to the campaign of the GM who did it.
     */
    @Test
    void theImageLibraryChanges_sendingNothing() throws Exception {
        Campaign c = campaign(false);
        try (BrokerMessageRecorder.Watch gmTopic = broker.watch(BoardEventPublisher.gmTopic(c.sessionId()))) {
            JsonNode image = body(ok(c.asGm(MockMvcRequestBuilders.multipart("/api/library/images")
                    .file(png("lion " + c.tag() + ".png"))))).get("image");
            String imagePath = "/api/library/images/" + image.get("id").asString();
            assertThat(image.get("name").asString()).isEqualTo("lion " + c.tag());

            String labelId = body(ok(c.asGm(json(MockMvcRequestBuilders.post("/api/library/labels"),
                    Map.of("name", "Beasts " + c.tag()))))).get("id").asString();
            assertThat(body(ok(c.asGm(json(MockMvcRequestBuilders.patch("/api/library/labels/" + labelId),
                    Map.of("name", "Cats " + c.tag()))))).get("name").asString()).isEqualTo("Cats " + c.tag());
            assertThat(body(ok(c.asGm(MockMvcRequestBuilders.put(imagePath + "/labels/" + labelId))))
                    .get("labels").get(0).get("name").asString()).isEqualTo("Cats " + c.tag());
            assertThat(body(ok(c.asGm(json(MockMvcRequestBuilders.patch(imagePath),
                    Map.of("name", "Stone lion " + c.tag()))))).get("name").asString())
                    .isEqualTo("Stone lion " + c.tag());

            JsonNode found = body(ok(c.asGm(MockMvcRequestBuilders.get("/api/library/images")
                    .param("name", c.tag()).param("label", labelId)))).get("images");
            assertThat(found.size()).isOne();
            assertThat(found.get(0).get("name").asString()).isEqualTo("Stone lion " + c.tag());

            assertThat(body(ok(c.asGm(MockMvcRequestBuilders.delete(imagePath + "/labels/" + labelId))))
                    .get("labels").size()).isZero();
            assertThat(body(ok(c.asGm(MockMvcRequestBuilders.get("/api/library/images")
                    .param("name", c.tag()).param("label", labelId)))).get("images").size()).isZero();

            assertThat(gmTopic.payloads()).isEmpty();
        }
    }

    /**
     * Several library pictures at once: labeled together, downloaded as one archive, moved to the trash (which an
     * editor still sees), restored and deleted for good, with nothing sent to a campaign.
     */
    @Test
    void severalLibraryPictures_changeTogether_throughTheTrash() throws Exception {
        Campaign c = campaign(false);
        try (BrokerMessageRecorder.Watch gmTopic = broker.watch(BoardEventPublisher.gmTopic(c.sessionId()))) {
            String a = body(ok(c.asGm(MockMvcRequestBuilders.multipart("/api/library/images")
                    .file(png("a " + c.tag() + ".png"))))).get("image").get("id").asString();
            String b = body(ok(c.asGm(MockMvcRequestBuilders.multipart("/api/library/images")
                    .file(png("b " + c.tag() + ".png"))))).get("image").get("id").asString();
            String labelId = body(ok(c.asGm(json(MockMvcRequestBuilders.post("/api/library/labels"),
                    Map.of("name", "Pair " + c.tag()))))).get("id").asString();

            JsonNode labeled = body(ok(c.asGm(json(MockMvcRequestBuilders.post("/api/library/images/labels"),
                    Map.of("imageIds", List.of(a, b), "add", List.of(labelId), "remove", List.of())))));
            assertThat(labeled.get("images").size()).isEqualTo(2);
            assertThat(labeled.get("images").get(1).get("labels").get(0).get("id").asString()).isEqualTo(labelId);
            assertThat(labeled.get("samples").size()).isZero();

            MvcResult zip = ok(c.asGm(MockMvcRequestBuilders.get("/api/library/images/download")
                    .param("id", a, b)));
            assertThat(zip.getResponse().getHeader("Content-Disposition")).contains("library-").contains(".zip");
            assertThat(zipEntries(zip.getResponse().getContentAsByteArray()))
                    .containsExactly("library-labels.json", "a " + c.tag() + ".png", "b " + c.tag() + ".png");

            assertThat(body(ok(c.asGm(json(MockMvcRequestBuilders.post("/api/library/images/trash"),
                    Map.of("ids", List.of(a, b)))))).asInt()).isEqualTo(2);
            assertThat(body(ok(c.asGm(MockMvcRequestBuilders.get("/api/library/images")
                    .param("name", c.tag())))).get("images").size()).isZero();
            assertThat(body(ok(c.asGm(MockMvcRequestBuilders.get("/api/library/images")
                    .param("name", c.tag()).param("trash", "true")))).get("images").size()).isEqualTo(2);
            ok(c.asGm(MockMvcRequestBuilders.get("/api/library/images/" + a)));

            assertThat(body(ok(c.asGm(json(MockMvcRequestBuilders.post("/api/library/images/restore"),
                    Map.of("ids", List.of(b)))))).get(0).get("trashedAt").isNull()).isTrue();
            assertThat(body(ok(c.asGm(json(MockMvcRequestBuilders.post("/api/library/images/delete"),
                    Map.of("ids", List.of(a)))))).asInt()).isOne();
            assertThat(body(ok(c.asGm(MockMvcRequestBuilders.get("/api/library/images")
                    .param("name", c.tag()).param("trash", "true")))).get("images").size()).isZero();

            assertThat(gmTopic.payloads()).isEmpty();
        }
    }

    /**
     * A sample picture is labeled together with a library picture, listed with its label, and downloaded in the same
     * archive or alone, with nothing sent to a campaign.
     */
    @Test
    void aSamplePicture_isLabeledAndDownloaded_withTheLibrarysPictures() throws Exception {
        Campaign c = campaign(false);
        try (BrokerMessageRecorder.Watch gmTopic = broker.watch(BoardEventPublisher.gmTopic(c.sessionId()))) {
            String a = body(ok(c.asGm(MockMvcRequestBuilders.multipart("/api/library/images")
                    .file(png("a " + c.tag() + ".png"))))).get("image").get("id").asString();
            String labelId = body(ok(c.asGm(json(MockMvcRequestBuilders.post("/api/library/labels"),
                    Map.of("name", "Sample " + c.tag()))))).get("id").asString();

            JsonNode labeled = body(ok(c.asGm(json(MockMvcRequestBuilders.post("/api/library/images/labels"),
                    Map.of("imageIds", List.of(a), "sampleKeys", List.of("wizard"), "add", List.of(labelId),
                            "remove", List.of())))));
            assertThat(labeled.get("images").size()).isOne();
            assertThat(labeled.get("samples").get(0).get("key").asString()).isEqualTo("wizard");
            assertThat(body(ok(c.asGm(MockMvcRequestBuilders.get("/api/library/samples")))).toString())
                    .contains(labelId);

            assertThat(zipEntries(ok(c.asGm(MockMvcRequestBuilders.get("/api/library/images/download")
                    .param("id", a).param("sample", "wizard"))).getResponse().getContentAsByteArray()))
                    .containsExactly("library-labels.json", "a " + c.tag() + ".png", "Wizard.webp");
            assertThat(zipEntries(ok(c.asGm(MockMvcRequestBuilders.get("/api/library/images/download")
                    .param("sample", "wizard"))).getResponse().getContentAsByteArray()))
                    .containsExactly("library-labels.json", "Wizard.webp");

            JsonNode parts = body(ok(c.asGm(MockMvcRequestBuilders.get("/api/library/parts"))));
            assertThat(parts.toString()).contains(a, "\"wizard\"");

            assertThat(gmTopic.payloads()).isEmpty();
        }
    }

    /**
     * A user's new name, which they choose or an admin gives them, is their name in every campaign they are in: each
     * campaign's GM gets it, here one the user runs and one they play in.
     */
    @Test
    void aUsersNewNameIsSentToEveryCampaignTheyAreIn() throws Exception {
        String tag = tag();
        SignedIn user = signIn("Wanderer " + tag, false);
        Map<UUID, UUID> participants = campaignsOf(user, tag);

        assertRenamedEverywhere(participants, "Strider " + tag, json(MockMvcRequestBuilders.put(
                "/api/me/display-name"), Map.of("displayName", "Strider " + tag)).with(authentication(user.token())));
        assertRenamedEverywhere(participants, "Elessar " + tag, json(MockMvcRequestBuilders.patch(
                "/api/admin/users/" + user.user().getId()), Map.of("displayName", "Elessar " + tag))
                .with(authentication(admin.token())));
    }

    /**
     * A user a superadmin makes an admin shows as one at once in every campaign they are in, by the shield the board
     * draws by their name, and no longer once they are unmade one.
     */
    @Test
    void someoneMadeAnAdminShowsAsOneInEveryCampaignAtOnce() throws Exception {
        String tag = tag();
        SignedIn superadmin = signIn("Chief superadmin", false);
        SignedIn helper = signIn("Helper " + tag, false);
        Map<UUID, UUID> participants = campaignsOf(helper, tag);
        UUID userId = helper.user().getId();

        for (boolean admin : new boolean[] {true, false}) {
            assertSentEverywhere(participants, json(MockMvcRequestBuilders.patch("/api/admin/users/" + userId),
                    Map.of("admin", admin)).with(authentication(superadmin.token())),
                    participant -> assertThat(participant.admin()).as("admin").isEqualTo(admin));
        }
    }

    @Test
    void anAdminBlockedLosesTheShieldInEveryCampaignAtOnce() throws Exception {
        String tag = tag();
        SignedIn superadmin = signIn("Chief superadmin", false);
        SignedIn helper = signIn("Blocked helper " + tag, false);
        Map<UUID, UUID> participants = campaignsOf(helper, tag);
        UUID userId = helper.user().getId();
        ok(json(MockMvcRequestBuilders.patch("/api/admin/users/" + userId), Map.of("admin", true))
                .with(authentication(superadmin.token())));

        assertSentEverywhere(participants, json(MockMvcRequestBuilders.patch("/api/admin/users/" + userId),
                Map.of("status", "BLOCKED")).with(authentication(superadmin.token())),
                participant -> assertThat(participant.admin()).as("admin").isFalse());
    }

    /** A campaign the user (approved here) runs and one they play in: each campaign's id with their participant's. */
    private Map<UUID, UUID> campaignsOf(SignedIn user, String tag) throws Exception {
        user.user().setStatus(UserStatus.APPROVED);
        appUsers.save(user.user());
        JsonNode theirs = body(ok(json(MockMvcRequestBuilders.post("/api/sessions"),
                Map.of("sessionName", "Theirs " + tag)).with(authentication(user.token()))));
        JsonNode other = body(ok(json(MockMvcRequestBuilders.post("/api/sessions"),
                Map.of("sessionName", "Other " + tag, "displayName", "Host"))));
        JsonNode joined = body(ok(json(MockMvcRequestBuilders.post("/api/sessions/join"),
                Map.of("joinCode", other.get("joinCode").asString(), "displayName", "ignored"))
                .with(authentication(user.token()))));
        return Map.of(UUID.fromString(theirs.get("sessionId").asString()),
                UUID.fromString(theirs.get("participantId").asString()),
                UUID.fromString(joined.get("sessionId").asString()),
                UUID.fromString(joined.get("participantId").asString()));
    }

    /** Sends the rename and expects each campaign's GM to get the participant's new name. */
    private void assertRenamedEverywhere(Map<UUID, UUID> participants, String name,
                                         AbstractMockHttpServletRequestBuilder<?> rename) throws Exception {
        assertSentEverywhere(participants, rename,
                participant -> assertThat(participant.displayName()).isEqualTo(name));
    }

    /** Makes the request and expects each campaign's GM to get the participant, once, as the check says. */
    private void assertSentEverywhere(Map<UUID, UUID> participants, AbstractMockHttpServletRequestBuilder<?> request,
                                      Consumer<ParticipantDto> check) throws Exception {
        Map<UUID, BrokerMessageRecorder.Watch> watches = participants.keySet().stream().collect(Collectors.toMap(
                Function.identity(), sessionId -> broker.watch(BoardEventPublisher.gmTopic(sessionId))));
        try {
            ok(request);
        } finally {
            watches.values().forEach(BrokerMessageRecorder.Watch::close);
        }
        watches.forEach((sessionId, watch) -> assertThat(events(watch)).as("campaign %s", sessionId)
                .filteredOn(event -> event.type() == EventType.PARTICIPANT_UPDATED)
                .singleElement().satisfies(event -> {
                    assertThat(event.participant().id()).isEqualTo(participants.get(sessionId));
                    check.accept(event.participant());
                }));
    }

    /**
     * Makes the request as the campaign's game master, with what it needs made first, and expects it done and the
     * case's event sent to the GM's topic, as the case says.
     */
    private void assertSent(Case change, Campaign campaign) throws Exception {
        AbstractMockHttpServletRequestBuilder<?> request = campaign.asGm(change.request().in(campaign));
        List<BoardEvent> sent;
        String response;
        try (BrokerMessageRecorder.Watch gmTopic = broker.watch(BoardEventPublisher.gmTopic(campaign.sessionId()))) {
            response = ok(request).getResponse().getContentAsString();
            // At once, but for the sheets that roll on changed tables, which are sent soon after the answer.
            await().untilAsserted(() -> assertThat(events(gmTopic)).as("sent to the GM").extracting(BoardEvent::type)
                    .contains(change.type()));
            sent = events(gmTopic);
        }
        assertThat(sent).as("sent to the GM").extracting(BoardEvent::type).contains(change.type());
        BoardEvent event = sent.stream().filter(e -> e.type() == change.type()).findFirst().orElseThrow();
        change.check().on(event, campaign, response);
    }

    /** The events sent while watched. */
    private List<BoardEvent> events(BrokerMessageRecorder.Watch watch) {
        return watch.payloads().stream().map(payload -> eventReader.<BoardEvent>readValue(payload)).toList();
    }

    /** The PC's sheet the event brings. */
    private static CharacterSheetDto heroSheet(BoardEvent event, Campaign campaign) {
        assertThat(event.sheet().tokenIds()).contains(campaign.hero());
        return event.sheet();
    }

    private static CharacterSheetDto.Skill dodge(CharacterSheetDto sheet) {
        return sheet.skills().stream().filter(skill -> skill.name().equals("Dodge")).findFirst().orElseThrow();
    }

    /** The derived value that rolls on the project's tables. */
    private static CharacterSheetDto.Value bonus(CharacterSheetDto sheet) {
        assertThat(sheet.values()).extracting(CharacterSheetDto.Value::name).containsExactly("Bonus");
        return sheet.values().getFirst();
    }

    /** A hit location table of one location on a d10, as a table project's library gives it. */
    private static HitLocationTableDto hitTable(String name) {
        return new HitLocationTableDto(null, name, HitRoll.only(10), List.of(Dtos.hitLocation(null, "Body", 1, 10)),
                null);
    }

    /** A creature that hits on the table {@link #hitTable} gives. */
    private static CreatureDto beast() {
        return new CreatureDto(null, "Beast", "type: NPC\nname: Beast\nhp:\n  table: Beast", null, null, "#123456",
                null, null);
    }

    /** A sheet layout: the stats in a column. */
    private static SheetLayoutNode layout() {
        return SheetLayoutNode.box("sheet", SheetLayoutNode.COLUMN, List.of(SheetLayoutNode.part("st", "stats")));
    }

    /**
     * A new campaign (see {@link Campaign}); {@code rollingOnTables}: with a table project of a table {@code bonus}
     * ("1") that the campaign's derived value Bonus rolls on, made as its game master makes them.
     */
    private Campaign campaign(boolean rollingOnTables) throws Exception {
        String tag = tag();
        MvcResult created = ok(json(MockMvcRequestBuilders.post("/api/sessions"),
                Map.of("sessionName", "Events " + tag, "displayName", "Morgan")));
        JsonNode info = body(created);
        ParticipantPrincipal gm = new ParticipantPrincipal(UUID.fromString(info.get("participantId").asString()),
                UUID.fromString(info.get("sessionId").asString()), Role.GM);
        Cookie[] cookies = created.getResponse().getCookies();
        BoardSnapshot board = board(snapshots, gm, gm.sessionId());
        CampaignStatDto stat = board.stats().getFirst();
        UUID hero = tokenCommands.addToken(gm, gm.sessionId(), board.maps().getFirst().id(), Dtos.addToken(
                TokenType.PC, "Hero", null, 35, 35, "#ff0000", null, null)).token().id();
        sheets.replace(gm, gm.sessionId(), hero, new SheetInput(Map.of(stat.abbreviation(), 12), Map.of("Dodge", 30),
                new SheetInput.Hp(12, Map.of()), null, Map.of("Dodge", 2), null, null, null, null));
        UUID image = images.store(gm, gm.sessionId(), png("map.png"), ImageType.BACKGROUND);
        Campaign campaign = new Campaign(tag, cookies, gm, board.maps().getFirst().id(), stat.id(), hero, image, null);
        return rollingOnTables ? rollingOnTables(campaign) : campaign;
    }

    /** The campaign with a table project its derived value rolls on, made over HTTP (see {@link #campaign}). */
    private Campaign rollingOnTables(Campaign c) throws Exception {
        UUID project = UUID.fromString(body(ok(c.asGm(json(MockMvcRequestBuilders.post("/api/generator/projects"),
                Map.of("name", "Rules " + c.tag(), "description", "", "isPublic", false))))).get("id").asString());
        Campaign rolling = new Campaign(c.tag(), c.cookies(), c.gm(), c.mapId(), c.statId(), c.hero(), c.image(),
                project);
        ok(c.asGm(MockMvcRequestBuilders.multipart(rolling.project("/tables/upload")).file(new MockMultipartFile(
                "files", "bonus.json5", "application/octet-stream",
                BONUS.formatted("1").getBytes(StandardCharsets.UTF_8)))));
        ok(c.asGm(json(MockMvcRequestBuilders.put(c.path("/stats")), Dtos.updateCampaignStats(
                board(snapshots, c.gm(), c.sessionId()).stats(), null,
                List.of(new DerivedValue("Bonus", "stats", "$[bonus value=1]")), List.of(project)))));
        return rolling;
    }

    /** A user signed in with Google under the name, with the tag's email (an admin if asked). */
    private SignedIn signIn(String name, boolean isAdmin) {
        String subject = UUID.randomUUID().toString();
        String email = email(name.substring(name.lastIndexOf(' ') + 1));
        Users.Account account = Users.Account.google(subject, email, true, name);
        users.signedIn(account, null);
        AppUser user = users.userOf(account).orElseThrow();
        if (isAdmin) {
            user.setStatus(UserStatus.APPROVED);
            user.setAdmin(true);
            user = appUsers.save(user);
        }
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", subject, "email", email, "email_verified", true, "name", name), "sub");
        return new SignedIn(user, new OAuth2AuthenticationToken(google, List.of(), "google"));
    }

    private static String email(String tag) {
        return "events-" + tag + "@example.com";
    }

    /** A word of its own, for the names a test makes in the shared database. */
    private static String tag() {
        return UUID.randomUUID().toString().substring(0, 8);
    }

    /** Sends the request with a CSRF token, as the app does, and expects it done (2xx). */
    private MvcResult ok(AbstractMockHttpServletRequestBuilder<?> request) throws Exception {
        MvcResult result = mvc.perform(request.with(xsrfToken())).andReturn();
        assertThat(result.getResponse().getStatus()).as(result.getResponse().getContentAsString()).isBetween(200, 299);
        return result;
    }

    /** The request with the body as JSON. */
    private AbstractMockHttpServletRequestBuilder<?> json(AbstractMockHttpServletRequestBuilder<?> request,
                                                          Object body) {
        return request.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
    }

    private JsonNode body(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsString());
    }

    /**
     * A small PNG picture to upload, of the file name, unlike that of any other name, since the library adds none it has
     * already.
     */
    private static MockMultipartFile png(String filename) throws IOException {
        BufferedImage picture = new BufferedImage(4, 3, BufferedImage.TYPE_INT_RGB);
        int unique = filename.hashCode();
        picture.setRGB(0, 0, unique & 0xffffff);
        picture.setRGB(1, 0, unique >>> 24);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(picture, "png", out);
        return new MockMultipartFile("file", filename, "image/png", out.toByteArray());
    }

    private static List<String> zipEntries(byte[] zip) throws IOException {
        List<String> names = new ArrayList<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            for (ZipEntry entry = in.getNextEntry(); entry != null; entry = in.getNextEntry()) {
                names.add(entry.getName());
            }
        }
        return names;
    }
}
