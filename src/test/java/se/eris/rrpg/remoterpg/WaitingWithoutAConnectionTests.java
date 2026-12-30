package se.eris.rrpg.remoterpg;

import com.zaxxer.hikari.HikariDataSource;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.LightSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignInitiative;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.FogThreads;
import se.eris.rrpg.remoterpg.service.FogThreadsProbe;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import javax.sql.DataSource;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * Who waits for one of the few threads that calculate has no connection to the database meanwhile: there are few of
 * those too, and as many boards or changes that wait with one as the pool has would leave none for anybody else.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Tag(TestTags.SLOW)
@Import({TestcontainersConfiguration.class, CountedSql.class})
@SpringBootTest(properties = "rrpg.store.flush-delay=1h")
@AutoConfigureMockMvc
class WaitingWithoutAConnectionTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    TokenCommands tokens;
    @Autowired
    WallCommands walls;
    @Autowired
    ImageService images;
    @Autowired
    UndoService undoService;
    @Autowired
    CombatTracker combats;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    FogService fog;
    @Autowired
    FogThreads threads;
    @Autowired
    PlayState state;
    @Autowired
    DataSource dataSource;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    MockMvc mvc;
    @Autowired
    FindByIndexNameSessionRepository<? extends Session> httpSessions;
    @Autowired
    SessionLogin logins;

    private UUID sessionId;
    private ParticipantPrincipal gm;
    private UUID mapId;

    @BeforeEach
    void setUp() {
        StoreProbe.awaitIds(state);
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Crowded");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
    }

    /**
     * Does the work, which has to wait for a thread, at least {@code times} times, and which has no connection of the
     * pool any of the times it does.
     */
    private void waitsWithoutAConnection(int times, Runnable work) throws Exception {
        HikariDataSource pool = dataSource.unwrap(HikariDataSource.class);
        int waits = FogThreadsProbe.atEachWait(threads, work, wait -> await().atMost(Duration.ofSeconds(3))
                .untilAsserted(() -> assertThat(pool.getHikariPoolMXBean().getActiveConnections())
                        .as("connections in use at wait %d", wait).isZero()));
        assertThat(waits).as("waits").isGreaterThanOrEqualTo(times);
    }

    private void light(UUID map) {
        maps.setLight(gm, sessionId, map, new LightSettings(true, "#000000", false, 100));
        UUID torch = tokens.addToken(gm, sessionId, map, Dtos.addToken(TokenType.NPC, "Torch", null, 350, 350,
                "#00ff00", null, null)).token().id();
        tokens.setLight(gm, sessionId, map, new SetTokenLightCommand(torch, new Light(6, "#ffffff", 1, true, true)));
    }

    /** A board as a browser asks for it, logged in as the GM. */
    private void boardOverHttp(Cookie browser) {
        overHttp(browser, "/board");
    }

    private void overHttp(Cookie browser, String path) {
        try {
            assertThat(mvc.perform(MockMvcRequestBuilders.get("/api/sessions/" + sessionId + path)
                    .cookie(browser).header("X-Participant-Id", gm.participantId())).andReturn().getResponse()
                    .getStatus()).isEqualTo(200);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private Cookie browser() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(httpSessions).doFilter(new MockHttpServletRequest(), response,
                (request, _) -> logins.login(gm, (HttpServletRequest) request));
        Cookie made = response.getCookie("SESSION");
        assertThat(made).isNotNull();
        return new Cookie("SESSION", made.getValue());
    }

    @Test
    void aBoardOfACampaignThatIsNotInMemory() throws Exception {
        light(mapId);
        light(maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id());
        Cookie browser = browser();
        StoreProbe.forget(state, sessionId);

        waitsWithoutAConnection(2, () -> boardOverHttp(browser));
        StoreProbe.forget(state, sessionId);
        waitsWithoutAConnection(2, () -> overHttp(browser, "/board?view=players&map=" + mapId));
    }

    @Test
    void aPreviewAndTheRecalculateButton() throws Exception {
        light(mapId);
        hero();
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        Cookie browser = browser();
        StoreProbe.forget(state, sessionId);

        waitsWithoutAConnection(1, () -> overHttp(browser, "/maps/" + mapId + "/preview?x=350&y=350"));
        waitsWithoutAConnection(1, () -> walls.recalculateFog(gm, sessionId, mapId));
    }

    private void hero() {
        tokens.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", null, 350, 350, "#0000ff", null,
                null));
    }

    /** As after a restart: the fight's log is read from the database, and then the next map's light is worked out. */
    @Test
    void aBoardWithAFightWhoseLogIsNotInMemory_andALitMapAfterIt() throws Exception {
        UUID orc = tokens.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 35, 35, "#00ff00",
                null, null)).token().id();
        initiative.update(gm, sessionId, InitiativeRules.DEFAULT.withFormula("d20").withWithoutSheet(""));
        combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(new CombatEntriesCommand.NewEntry(
                List.of(orc), null, null, null, null))));
        light(maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id());
        Cookie browser = browser();
        StoreProbe.forget(state, sessionId);
        FogThreadsProbe.forgetFightLogs(combats, List.of(mapId));

        waitsWithoutAConnection(1, () -> boardOverHttp(browser));
    }

    private UUID picture(byte[] png) {
        return images.store(gm, sessionId, new MockMultipartFile("file", "map.png", "image/png", png),
                ImageType.BACKGROUND);
    }

    @Test
    void aNewPictureOfAMapWithFog_andItsUndo() throws Exception {
        hero();
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        maps.setImage(gm, sessionId, mapId, picture(TestImages.pngOfNumber(1)), 700, 700);
        UUID image = picture(TestImages.pngOfNumber(2));
        UUID undoId = UUID.randomUUID();
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();

        waitsWithoutAConnection(1, () -> maps.setImage(gm, sessionId, mapId, image, 700, 700, undoId));
        waitsWithoutAConnection(1, () -> undoService.restore(gm, sessionId, new RestoreCommand(undoId)));
    }

    /** What the PCs saw is moved with the board, unless nothing is kept of it, as of a map from a file without it. */
    @Test
    void aBoardFittedToItsPicture_whenNothingIsKeptOfItsFog() throws Exception {
        hero();
        maps.setImage(gm, sessionId, mapId, picture(TestImages.pngOfSize(1400, 1400)), 700, 700);
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, true));
        AwaitFog.done(fog); // one under way for the new PC would keep it again
        StoreProbe.forget(state, sessionId);
        state.inNewTransaction(() -> assertThat(jdbc.update("delete from fog_state where map_id = ?", mapId))
                .isEqualTo(1));
        assertThat(state.committed(sessionId)).as("read again, as the check of a request's login does").isNotNull();

        waitsWithoutAConnection(1, () -> maps.fitBoardToPicture(gm, sessionId, mapId));
    }

    /** The board shows one moment: not the orc of before the wait, by the fog of after it. */
    @Test
    void whatIsRevealedWhileABoardWaitsDoesNotShowWhatStoodThereBefore() throws Exception {
        light(mapId);
        UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
        maps.setRevealed(gm, sessionId, cave, new RevealMapCommand(true));
        maps.updateFogSettings(gm, sessionId, cave, new FogSettings(true, false));
        UUID orc = tokens.addToken(gm, sessionId, cave, Dtos.addToken(TokenType.NPC, "Orc", null, 350, 350, "#00ff00",
                null, null)).token().id();
        tokens.setTokenRevealed(gm, sessionId, cave, new RevealTokenCommand(orc, true));
        assertThat(caveOf(TestCampaign.board(snapshots, gm, sessionId, true), cave).tokens()).isEmpty();
        AtomicReference<BoardSnapshot> players = new AtomicReference<>();

        int waits = FogThreadsProbe.atEachWait(threads,
                () -> players.set(TestCampaign.board(snapshots, gm, sessionId, true)), _ -> {
                    tokens.removeToken(gm, sessionId, cave, Dtos.removeToken(orc));
                    maps.updateFogSettings(gm, sessionId, cave, new FogSettings(false, false));
                });

        assertThat(waits).isEqualTo(1);
        assertThat(caveOf(players.get(), cave).tokens()).isEmpty();
    }

    private static MapBoardDto caveOf(BoardSnapshot board, UUID cave) {
        return board.maps().stream().filter(map -> map.id().equals(cave)).findFirst().orElseThrow();
    }
}
