package se.eris.rrpg.remoterpg;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.LazyConnectionDataSourceProxy;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MeasureCommand;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.PastSessionDto;
import se.eris.rrpg.remoterpg.dto.PingCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SafetyCardKind;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.TemplateCommand;
import se.eris.rrpg.remoterpg.dto.TemplateShape;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignInitiative;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.PastSessions;
import se.eris.rrpg.remoterpg.service.SafetyCards;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TimeKeeper;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.store.DelayedWrites;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * What a board in play does all the time (moving tokens, drawing, notes, hit points, turns, the game time, rolls,
 * fights) needs no database: the changes are made in memory and written a while later, all of a campaign at once, or with a change that
 * is written as it commits (a new map). Nor does what only reads the play state (a measure, a ping, an area template,
 * a read of the board): its read-only transaction takes no connection from the pool.
 */
@Import({TestcontainersConfiguration.class, CountedSql.class})
@SpringBootTest(properties = "rrpg.store.flush-delay=1h")
class HotPathTests {

    @Autowired
    SessionService sessions;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    DrawingCommands drawingCommands;
    @Autowired
    NoteCommands noteCommands;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    SafetyCards safetyCards;
    @Autowired
    TurnTracker turns;
    @Autowired
    TimeKeeper time;
    @Autowired
    MapService maps;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    DiceRolls dice;
    @Autowired
    CombatTracker combats;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    PastSessions pastSessions;
    @Autowired
    PlayState state;
    @Autowired
    DelayedWrites delayed;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    CountedSql.Counter sql;
    @Autowired
    DataSource dataSource;

    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;
    UUID orc;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Busy board");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 35, 35,
                "#00ff00", null, null)).token().id();
        sheets.replace(gm, sessionId, orc, Dtos.sheetInput(Map.of(), Map.of(), new SheetInput.Hp(15, Map.of())));
        StoreProbe.writeNow(state, sessionId);
    }

    /** Runs the work, which must take no connection and send no statement. */
    private void withoutTheDatabase(Runnable work) {
        sql.clear();
        work.run();
        assertThat(sql.statements()).isEmpty();
        assertThat(sql.connections()).isZero();
    }

    /** The campaign's map as the GM gets it, to see that the work was done. */
    private MapBoardDto map() {
        return board(snapshots, gm, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    @Test
    void aMoveThatEndsADrag() {
        withoutTheDatabase(() -> tokenCommands.moveToken(gm, sessionId, mapId,
                new MoveTokenCommand(orc, 140, 70, null, true)));

        assertThat(map().tokens()).filteredOn(t -> t.id().equals(orc)).singleElement()
                .extracting(TokenDto::x, TokenDto::y).containsExactly(140.0, 70.0);
    }

    @Test
    void aDrawing() {
        withoutTheDatabase(() -> drawingCommands.addStroke(gm, sessionId, mapId,
                new AddStrokeCommand("#123456", 3, List.of(10.0, 10.0, 50.0, 60.0), null, null)));

        assertThat(map().strokes()).singleElement().satisfies(stroke -> {
            assertThat(stroke.color()).isEqualTo("#123456");
            assertThat(stroke.points()).containsExactly(10.0, 10.0, 50.0, 60.0);
        });
    }

    @Test
    void aNoteMadeAndMoved() {
        UUID note = UUID.randomUUID();
        noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(note, "Trap", 70, 70)); // checks its id is new
        withoutTheDatabase(() -> noteCommands.moveNote(gm, sessionId, mapId,
                new MoveNoteCommand(note, 140, 140, true)));

        assertThat(map().notes()).singleElement().extracting(NoteDto::id, NoteDto::title, NoteDto::x, NoteDto::y)
                .containsExactly(note, "Trap", 140.0, 140.0);
    }

    @Test
    void aChangeOfHitPoints() {
        withoutTheDatabase(() -> sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(null, 10)));

        assertThat(sheets.get(gm, sessionId, orc).total().current()).isEqualTo(10);
    }

    /** Otherwise a connection counted would be one asked for, not one taken (see {@link CountedSql}). */
    @Test
    void theApplicationsDataSourceIsTheLazyOne_aroundTheCountedPool() {
        assertThat(dataSource).isInstanceOfSatisfying(LazyConnectionDataSourceProxy.class,
                lazy -> assertThat(lazy.getTargetDataSource()).isNotInstanceOf(HikariDataSource.class));
    }

    @Test
    void aMeasureWithTheRuler() {
        withoutTheDatabase(() -> assertThat(drawingCommands.measure(gm, sessionId, mapId,
                new MeasureCommand(35.0, 35.0, 140.0, 70.0, false, true, null, null))).isNotNull());
    }

    @Test
    void anAreaTemplate() {
        withoutTheDatabase(() -> assertThat(drawingCommands.template(gm, sessionId, mapId,
                new TemplateCommand(TemplateShape.CIRCLE, 70.0, 70.0, null, null, 140.0, 70.0, 2.0, false, true, null,
                        null))).isNotNull());
    }

    @Test
    void aPing() {
        withoutTheDatabase(() -> assertThat(drawingCommands.ping(gm, sessionId, mapId, new PingCommand(70, 70, false)))
                .isNotNull());
    }

    @Test
    void aSafetyCard() {
        withoutTheDatabase(() -> assertThat(safetyCards.play(gm, sessionId, SafetyCardKind.PAUSE)).isPresent());
    }

    @Test
    void aReadOfTheBoard() {
        map(); // the first read after a start reads the campaign's dice log

        withoutTheDatabase(() -> assertThat(map().tokens()).extracting(TokenDto::id).containsExactly(orc));
    }

    @Test
    void aLookAtTheMapAsThePlayersSeeIt() {
        withoutTheDatabase(() -> assertThat(snapshots.previewMap(gm, sessionId, mapId, 35, 35)).isNotNull());
    }

    @Test
    void theNextTurn_andATurnSetByHand() {
        turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));

        withoutTheDatabase(() -> turns.nextTurn(gm, sessionId, mapId));
        withoutTheDatabase(() -> turns.setTurn(gm, sessionId, mapId, new SetTurnCommand(7)));

        assertThat(map().turn()).isEqualTo(7);
        assertThat(jdbc.queryForObject("select turn from game_map where id = ?", Integer.class, mapId))
                .as("in the database, until it is written").isNotEqualTo(7);
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(jdbc.queryForObject("select turn from game_map where id = ?", Integer.class, mapId)).isEqualTo(7);
    }

    @Test
    void aMapHiddenFromThePlayers() {
        withoutTheDatabase(() -> maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(false)));

        assertThat(map().revealed()).isFalse();
    }

    @Test
    void theGameTimeKept() {
        withoutTheDatabase(() -> time.update(gm, sessionId, GameTime.DEFAULT.withKept(true).withNow(3_600L)));

        assertThat(board(snapshots, gm, sessionId).settings().time().now()).isEqualTo(3_600L);
    }

    @Test
    void aNewMapIsWrittenAsItIsMade_withWhatWaitedOfTheCampaign() {
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, 280, 70, null, true));
        turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
        turns.setTurn(gm, sessionId, mapId, new SetTurnCommand(3));
        sql.clear();

        maps.addMap(gm, sessionId, new AddMapCommand("Cellar"));

        assertThat(sql.connections()).as("one transaction writes it all").isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from game_map where session_id = ?", Integer.class, sessionId))
                .isEqualTo(2);
        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(280);
        assertThat(jdbc.queryForObject("select turn from game_map where id = ?", Integer.class, mapId)).isEqualTo(3);
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }

    @Test
    void whoReadsTheCampaignsInTheDatabaseGetsWhatWaitedOfThem() {
        time.update(gm, sessionId, GameTime.DEFAULT.withKept(true).withNow(7_200L));
        assertThat(delayed.hasUnwritten(sessionId)).isTrue();

        GameSession read = campaigns.findCommitted(List.of(sessionId)).get(sessionId);

        assertThat(read.getTime().now()).isEqualTo(7_200L);
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }

    @Test
    void aRoll_andAHiddenOneShown() {
        map(); // the first read of the board reads the campaign's dice log
        withoutTheDatabase(() -> dice.roll(gm, sessionId, new RollCommand("d20", false, null, false, null, null,
                null)));
        RollDto hidden = dice.roll(gm, sessionId, new RollCommand("d6", true, null, false, null, null, null));

        withoutTheDatabase(() -> dice.reveal(gm, sessionId, hidden.id()));

        assertThat(delayed.hasUnwritten(sessionId)).isTrue();
        assertThat(jdbc.queryForObject("select count(*) from dice_roll where session_id = ?", Integer.class,
                sessionId)).as("in the database, until the campaign is saved").isZero();
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(jdbc.queryForList("select hidden from dice_roll where session_id = ? order by at, id",
                Boolean.class, sessionId)).containsExactly(false, false);
    }

    @Test
    void aFight_fromItsStartToItsEnd() {
        initiative.update(gm, sessionId, InitiativeRules.DEFAULT.withFormula("d20").withWithoutSheet(""));
        map();
        CombatEntriesCommand theOrc = new CombatEntriesCommand(List.of(new CombatEntriesCommand.NewEntry(
                List.of(orc), null, null, null, null)));

        withoutTheDatabase(() -> combats.start(gm, sessionId, mapId, theOrc));
        withoutTheDatabase(() -> combats.next(gm, sessionId, mapId, new CombatEntryCommand(null)));
        withoutTheDatabase(this::map);
        withoutTheDatabase(() -> combats.end(gm, sessionId, mapId));

        assertThat(jdbc.queryForObject("select count(*) from fight where session_id = ?", Integer.class, sessionId))
                .isZero();
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(jdbc.queryForObject("select count(*) from fight where session_id = ? and ended_at is not null",
                Integer.class, sessionId)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from fight_log_line l join fight f on f.id = l.fight_id"
                + " where f.session_id = ?", Integer.class, sessionId)).isPositive();
    }

    @Test
    void whoReadsThePastSessionsGetsTheRollsAndFightsThatWaited() {
        initiative.update(gm, sessionId, InitiativeRules.DEFAULT.withFormula("d20").withWithoutSheet(""));
        map();
        dice.roll(gm, sessionId, new RollCommand("d20", false, null, false, null, null, null));
        combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(new CombatEntriesCommand.NewEntry(
                List.of(orc), null, null, null, null))));
        combats.end(gm, sessionId, mapId);
        assertThat(delayed.hasUnwritten(sessionId)).isTrue();

        PastSessionDto today = pastSessions.list(gm, sessionId).getFirst();

        assertThat(today.rolls()).isPositive();
        assertThat(today.fights()).isEqualTo(1);
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }

    @Test
    void aPlannedStopWritesWhatWaits() {
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, 280, 70, null, true));
        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(35);

        delayed.stop();
        try {
            assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(280);
        } finally {
            delayed.start();
        }
    }

    @Test
    void whatWaitsIsWrittenLater_eachThingOnce() {
        for (int x = 70; x <= 210; x += 35) {
            tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, x, 70, null, true));
        }
        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(35);

        sql.clear();
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();

        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(210);
        assertThat(sql.statements()).filteredOn(statement -> statement.startsWith("insert into token ")).hasSize(1);
    }
}
