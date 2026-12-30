package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.session.Session;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.jspecify.annotations.Nullable;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.core.Ordered;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DelegatingDataSource;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignInitiative;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.UserChanges;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.UsersProbe;
import se.eris.rrpg.remoterpg.service.UnsavedCampaigns;
import se.eris.rrpg.remoterpg.store.DatabaseAway;
import se.eris.rrpg.remoterpg.store.DatabaseWatch;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import se.eris.rrpg.remoterpg.store.DelayedWrites;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.JsonColumn;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import javax.sql.DataSource;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.mockito.Mockito.doReturn;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * A game in play goes on while the database cannot be reached: what play changes is kept in memory, waits, and is
 * written once the database is back. Only what is written as it commits (a new map) fails meanwhile, at once and in
 * words.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import({TestcontainersConfiguration.class, PlayWhileTheDatabaseIsAwayTests.Away.class})
@SpringBootTest(properties = "rrpg.store.flush-delay=1h")
@AutoConfigureMockMvc
class PlayWhileTheDatabaseIsAwayTests {

    /** The pool gives no connection while {@link #AWAY}, as when the database is down or the network is. */
    @TestConfiguration(proxyBeanMethods = false)
    static class Away {

        /** Declared as what it is: Spring goes by the declared type to tell whether a post processor has an order. */
        @Bean
        static Wrapping poolThatCanBeAway() {
            return new Wrapping();
        }

        /** Around the pool itself, inside the application's data source that takes connections lazily. */
        static final class Wrapping implements BeanPostProcessor, Ordered {

            @Override
            public Object postProcessAfterInitialization(Object bean, String name) {
                return bean instanceof DataSource pool && !(bean instanceof Refusing) ? new Refusing(pool) : bean;
            }

            @Override
            public int getOrder() {
                return 0;
            }
        }

        private static final class Refusing extends DelegatingDataSource {

            Refusing(DataSource pool) {
                super(pool);
            }

            @Override
            public Connection getConnection() throws SQLException {
                if (AWAY.get()) {
                    throw new SQLTransientConnectionException("The test's database is away");
                }
                return super.getConnection();
            }
        }
    }

    static final AtomicBoolean AWAY = new AtomicBoolean();

    @Autowired
    UserChanges userChanges;
    @Autowired
    SessionService sessions;
    @Autowired
    MockMvc mvc;
    @Autowired
    FindByIndexNameSessionRepository<? extends Session> httpSessions;
    @Autowired
    SessionLogin logins;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    TurnTracker turns;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    MapService maps;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    DiceRolls dice;
    @Autowired
    CombatTracker combats;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    PlayState state;
    @Autowired
    DelayedWrites delayed;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    Users users;
    @Autowired
    CampaignMembers members;
    @Autowired
    UserAccess access;
    @Autowired
    DatabaseWatch database;
    @MockitoSpyBean
    UnsavedCampaigns unsaved;

    ParticipantPrincipal gm;
    UUID sessionId;
    String joinCode;
    UUID mapId;
    UUID orc;

    @BeforeEach
    void setUp() {
        UsersProbe.keepAgain(userChanges);
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Through an outage");
        sessionId = campaign.sessionId();
        joinCode = campaign.joinCode();
        gm = campaign.gm();
        mapId = campaign.mapId();
        orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 35, 35,
                "#00ff00", null, null)).token().id();
        sheets.replace(gm, sessionId, orc, Dtos.sheetInput(Map.of(), Map.of(), new SheetInput.Hp(15, Map.of())));
        initiative.update(gm, sessionId, InitiativeRules.DEFAULT.withFormula("d20").withWithoutSheet(""));
        board(snapshots, gm, sessionId); // the first read of the board reads the campaign's logs
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
    }

    @AfterEach
    void theDatabaseIsBack() {
        comeBack();
        StoreProbe.writeNow(state, sessionId);
    }

    /** The database can be reached again, and has been asked. */
    private void comeBack() {
        AWAY.set(false);
        assertThat(database.ping()).isTrue();
    }

    /** What the board tells its GMs, and players, of what is not saved. */
    private @Nullable Instant toldUnsaved(ParticipantPrincipal viewer, boolean asPlayers) {
        return snapshots.snapshot(viewer, null, sessionId, asPlayers, null).unsavedSince();
    }

    /** The first to need the database finds out that it is away; the pool is not asked for the others. */
    @Test
    void theBrowserIsToldInWordsWhatFails_andNobodyWaitsForThePoolAgain() throws Exception {
        Cookie browser = browserOf(null, gm);
        assertThat(hpOverHttp(browser, 12)).isEqualTo(200);
        AWAY.set(true);

        for (int i = 0; i < 3; i++) {
            mvc.perform(MockMvcRequestBuilders.put("/api/sessions/{campaign}/name", sessionId).cookie(browser)
                            .header("X-Participant-Id", gm.participantId()).contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"Renamed\"}").with(MockMvcCsrf.xsrfToken()))
                    .andExpect(status().isServiceUnavailable())
                    .andExpect(jsonPath("$.message").value(DatabaseAway.CANNOT_SAVE));
        }

        assertThat(database.isAway()).isTrue();
        assertThat(hpOverHttp(browser, 9)).as("play goes on").isEqualTo(200);
        assertThat(board(snapshots, gm, sessionId).sessionName()).isEqualTo("Through an outage");
        comeBack();
        assertThat(database.isAway()).isFalse();
    }

    @Test
    void theGmsAreToldSinceWhenNothingIsSaved_untilItIs_andThePlayersNever() {
        ParticipantDto joined = members.join(new JoinSessionRequest(joinCode, "Pia", null), null).participant();
        ParticipantPrincipal player = new ParticipantPrincipal(joined.id(), sessionId, joined.role());
        AWAY.set(true);
        Instant before = Instant.now().truncatedTo(ChronoUnit.MILLIS);
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, 140, 70, null, true));
        Instant since = delayed.unsavedFor(Duration.ZERO).get(sessionId);
        assertThat(since).isBetween(before, Instant.now());
        assertThat(toldUnsaved(gm, false)).as("not yet: it has only just changed").isNull();

        doReturn(since).when(unsaved).since(sessionId);

        assertThat(toldUnsaved(gm, false)).isEqualTo(since);
        assertThat(toldUnsaved(gm, true)).as("in the player view too").isEqualTo(since);
        assertThat(toldUnsaved(player, false)).isNull();
        comeBack();
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(delayed.unsavedFor(Duration.ZERO)).doesNotContainKey(sessionId);
    }

    /** A browser's HTTP session as saved when the request that logged it in ended; the cookie that names it. */
    private Cookie browserOf(@Nullable SecurityContext signIn, ParticipantPrincipal... loggedInAs) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        new SessionRepositoryFilter<>(httpSessions).doFilter(new MockHttpServletRequest(), response, (request, _) -> {
            HttpServletRequest http = (HttpServletRequest) request;
            if (signIn != null) {
                http.getSession().setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                        signIn);
            }
            for (ParticipantPrincipal login : loggedInAs) {
                logins.login(login, http);
            }
        });
        Cookie made = response.getCookie("SESSION");
        assertThat(made).isNotNull();
        return new Cookie("SESSION", made.getValue());
    }

    /** Sets the orc's hit points over HTTP, as the browser logged in as the GM; the answer's status. */
    private int hpOverHttp(Cookie browser, int hp) {
        try {
            return mvc.perform(MockMvcRequestBuilders.put("/api/sessions/{campaign}/tokens/{token}/sheet/hp",
                            sessionId, orc).cookie(browser).header("X-Participant-Id", gm.participantId())
                    .contentType(MediaType.APPLICATION_JSON).content("{\"locationId\":null,\"current\":" + hp + "}")
                    .with(MockMvcCsrf.xsrfToken())).andReturn().getResponse().getStatus();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private int getOverHttp(Cookie browser, ParticipantPrincipal as, String path) {
        try {
            return mvc.perform(MockMvcRequestBuilders.get(path).cookie(browser)
                    .header("X-Participant-Id", as.participantId())).andReturn().getResponse().getStatus();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * A browser in play goes on, its HTTP session being kept in memory. What changes the session is written as its
     * request ends, so a campaign logout fails meanwhile, and the browser is still logged in.
     */
    @Test
    void aBrowserLoggedInToTheCampaignPlaysOn_andCannotLogOutMeanwhile() throws Exception {
        Cookie browser = browserOf(null, gm);
        assertThat(hpOverHttp(browser, 12)).as("the first request, which reads the session").isEqualTo(200);
        AWAY.set(true);

        assertThat(hpOverHttp(browser, 9)).isEqualTo(200);
        assertThat(getOverHttp(browser, gm, "/api/me")).isEqualTo(200);
        mvc.perform(MockMvcRequestBuilders.post("/api/logout").cookie(browser)
                        .header("X-Participant-Id", gm.participantId()).with(MockMvcCsrf.xsrfToken()))
                .andExpect(status().isServiceUnavailable()) // it is written as its request ends
                .andExpect(jsonPath("$.message").value(DatabaseAway.CANNOT_SAVE));
        assertThat(getOverHttp(browser, gm, "/api/me"))
                .as("the session is no longer kept: the database decides, and cannot be asked").isEqualTo(503);

        comeBack();
        assertThat(getOverHttp(browser, gm, "/api/me")).as("still logged in").isEqualTo(200);
        assertThat(sheets.get(gm, sessionId, orc).total().current()).isEqualTo(9);
    }

    /** A browser whose session the server has not read yet is not told that it has none, which would log it out. */
    @Test
    void aBrowserWhoseSessionWasNotReadYetIsNotLoggedOut() throws Exception {
        Cookie browser = browserOf(null, gm);
        AWAY.set(true);

        assertThat(getOverHttp(browser, gm, "/api/me")).isEqualTo(503);

        comeBack();
        assertThat(getOverHttp(browser, gm, "/api/me")).isEqualTo(200);
    }

    private MapBoardDto map() {
        return board(snapshots, gm, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    @Test
    void playGoesOn_andIsWrittenOnceTheDatabaseIsBack() {
        AWAY.set(true);

        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, 140, 70, null, true));
        turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        turns.nextTurn(gm, sessionId, mapId);
        sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(null, 10));
        dice.roll(gm, sessionId, new RollCommand("d20", false, null, false, null, null, null));

        MapBoardDto played = map();
        assertThat(board(snapshots, gm, sessionId).rolls()).isNotEmpty();
        assertThat(played.turn()).isEqualTo(2);
        assertThat(played.tokens()).filteredOn(t -> t.id().equals(orc)).singleElement()
                .extracting(TokenDto::x, TokenDto::y).containsExactly(140.0, 70.0);
        assertThat(sheets.get(gm, sessionId, orc).total().current()).isEqualTo(10);
        assertThat(StoreProbe.writeNow(state, sessionId)).as("written while it is away").isFalse();
        assertThat(delayed.unwritten()).isPositive();
        assertThat(delayed.hasUnwritten(sessionId)).isTrue();

        comeBack();

        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(140);
        assertThat(jdbc.queryForObject("select turn from game_map where id = ?", Integer.class, mapId)).isEqualTo(2);
        assertThat(jdbc.queryForObject("select count(*) from dice_roll where session_id = ?", Integer.class,
                sessionId)).isPositive();
    }

    /** The GM still decides what the players see, and whether they move. */
    @Test
    void theGmHidesAMapAndPausesThePlayers_andBothAreWrittenOnceTheDatabaseIsBack() {
        AWAY.set(true);

        maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(false));
        boardSettings.updateSettings(gm, sessionId, new SettingsChange(null, null, null, null, null, null, null, true));

        assertThat(map().revealed()).isFalse();
        assertThat(board(snapshots, gm, sessionId).settings().playersFrozen()).isTrue();
        SettingsChange noDrawing = new SettingsChange(null, null, false, null);
        assertThatThrownBy(() -> boardSettings.updateSettings(gm, sessionId, noDrawing))
                .as("what else they may do").isInstanceOf(DataAccessException.class);

        comeBack();

        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(jdbc.queryForObject("select revealed from game_map where id = ?", Boolean.class, mapId)).isFalse();
        assertThat(jdbc.queryForObject("select rules from game_session where id = ?", String.class, sessionId))
                .contains("\"playersFrozen\":true");
    }

    /** Who is signed in and whether they are blocked are known from the users read before, so their play goes on. */
    @Test
    void aSignedInPlayersLoginStillCounts_andTheyPlayOn() {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Users.Account account = Users.Account.google(tag, "away-" + tag + "@example.com", true, "Away");
        users.signedIn(account, null);
        UUID userId = users.userOf(account).orElseThrow().getId();
        ParticipantDto joined = members.join(new JoinSessionRequest(joinCode, null, null), userId).participant();
        ParticipantPrincipal player = new ParticipantPrincipal(joined.id(), sessionId, joined.role());
        AWAY.set(true);

        assertThat(access.activeParticipant(player.participantId(), new UserAccess.KeptWith(userId, 0))).isPresent();
        assertThat(users.signInOf(account).role()).isEqualTo(Users.ServerRole.PENDING);
        dice.roll(player, sessionId, new RollCommand("d20", false, null, false, null, null, null));

        assertThat(board(snapshots, gm, sessionId).rolls()).isNotEmpty();
        assertThat(board(snapshots, gm, sessionId).participants()).hasSize(2);
    }

    /** The first on its map, which counts turns from then on. */
    @Test
    void aFightGoesOn_andItsLogIsWrittenOnceTheDatabaseIsBack() {
        AWAY.set(true);

        combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(new CombatEntriesCommand.NewEntry(
                List.of(orc), null, null, null, null))));
        combats.next(gm, sessionId, mapId, new CombatEntryCommand(null));

        MapBoardDto fought = map();
        assertThat(fought.combat()).isNotNull();
        assertThat(fought.combatLog()).isNotEmpty();
        combats.end(gm, sessionId, mapId);
        assertThat(map().combat()).isNull();
        assertThat(StoreProbe.writeNow(state, sessionId)).as("written while it is away").isFalse();

        comeBack();

        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(jdbc.queryForObject("select count(*) from fight where session_id = ? and ended_at is not null",
                Integer.class, sessionId)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from fight_log_line l join fight f on f.id = l.fight_id"
                + " where f.session_id = ?", Integer.class, sessionId)).isEqualTo(fought.combatLog().size());
        assertThat(countsTurnsInTheDatabase()).isTrue();
    }

    @Test
    void theGmHasTheMapCountTurns_andNoLonger() {
        AWAY.set(true);

        turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        assertThat(map().turnsEnabled()).isTrue();
        turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(false));
        assertThat(map().turnsEnabled()).isFalse();
        turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));

        comeBack();
        assertThat(countsTurnsInTheDatabase()).isFalse();
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(countsTurnsInTheDatabase()).isTrue();
    }

    private boolean countsTurnsInTheDatabase() {
        return JsonColumn.MAP_RULES.read(jdbc.queryForObject("select rules from game_map where id = ?", String.class,
                mapId)).turnsEnabled();
    }

    @Test
    void whatIsWrittenAsItCommitsFailsMeanwhile_leavingPlayAndWhatWaitsAsTheyWere() {
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, 140, 70, null, true));
        AWAY.set(true);

        assertThatThrownBy(() -> maps.addMap(gm, sessionId, new AddMapCommand("Cellar")))
                .isInstanceOf(DataAccessException.class);

        assertThat(board(snapshots, gm, sessionId).maps()).hasSize(1);
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, 210, 70, null, true));
        assertThat(delayed.hasUnwritten(sessionId)).isTrue();

        comeBack();
        maps.addMap(gm, sessionId, new AddMapCommand("Cellar"));

        assertThat(board(snapshots, gm, sessionId).maps()).hasSize(2);
        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(210);
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }
}
