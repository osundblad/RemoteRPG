package se.eris.rrpg.remoterpg;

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
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.store.DelayedWrites;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * A game in play goes on while the database cannot be reached: what play changes is kept in memory, waits, and is
 * written once the database is back. Only what is written as it commits (a new map) fails meanwhile.
 */
@Import({TestcontainersConfiguration.class, PlayWhileTheDatabaseIsAwayTests.Away.class})
@SpringBootTest(properties = "rrpg.store.flush-delay=1h")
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
    SessionService sessions;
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
    PlayState state;
    @Autowired
    DelayedWrites delayed;
    @Autowired
    JdbcTemplate jdbc;

    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;
    UUID orc;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Through an outage");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 35, 35,
                "#00ff00", null, null)).token().id();
        sheets.replace(gm, sessionId, orc, Dtos.sheetInput(Map.of(), Map.of(), new SheetInput.Hp(15, Map.of())));
        turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        board(snapshots, gm, sessionId); // the first read of the board reads the campaign's logs
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
    }

    @AfterEach
    void theDatabaseIsBack() {
        AWAY.set(false);
        StoreProbe.writeNow(state, sessionId);
    }

    private MapBoardDto map() {
        return board(snapshots, gm, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    @Test
    void playGoesOn_andIsWrittenOnceTheDatabaseIsBack() {
        AWAY.set(true);

        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, 140, 70, null, true));
        turns.nextTurn(gm, sessionId, mapId);
        sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(null, 10));

        MapBoardDto played = map();
        assertThat(played.turn()).isEqualTo(2);
        assertThat(played.tokens()).filteredOn(t -> t.id().equals(orc)).singleElement()
                .extracting(TokenDto::x, TokenDto::y).containsExactly(140.0, 70.0);
        assertThat(sheets.get(gm, sessionId, orc).total().current()).isEqualTo(10);
        assertThat(StoreProbe.writeNow(state, sessionId)).as("written while it is away").isFalse();
        assertThat(delayed.unwritten()).isPositive();
        assertThat(delayed.hasUnwritten(sessionId)).isTrue();

        AWAY.set(false);

        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(140);
        assertThat(jdbc.queryForObject("select turn from game_map where id = ?", Integer.class, mapId)).isEqualTo(2);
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

        AWAY.set(false);
        maps.addMap(gm, sessionId, new AddMapCommand("Cellar"));

        assertThat(board(snapshots, gm, sessionId).maps()).hasSize(2);
        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(210);
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }
}
