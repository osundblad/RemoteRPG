package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetCurrentHpRequest;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.store.DelayedWrites;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * What a board in play does all the time (moving tokens, drawing, notes, hit points) needs no database: the changes are
 * made in memory and written a while later, many at once.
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
    PlayState state;
    @Autowired
    DelayedWrites delayed;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    CountedSql.Counter sql;

    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;
    UUID orc;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Busy board", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        orc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Orc", null, 35, 35,
                "#00ff00", null, null)).token().id();
        sheets.replace(gm, sessionId, orc, new SheetInput(Map.of(), Map.of(), new SheetInput.Hp(15, Map.of())));
        state.writeNow(sessionId);
    }

    /** Runs the work, which must take no connection and send no statement. */
    private void withoutTheDatabase(Runnable work) {
        sql.clear();
        work.run();
        assertThat(sql.statements()).isEmpty();
        assertThat(sql.connections()).isZero();
    }

    @Test
    void aMoveThatEndsADrag() {
        withoutTheDatabase(() -> tokenCommands.moveToken(gm, sessionId, mapId,
                new MoveTokenCommand(orc, 140, 70, null, true)));
    }

    @Test
    void aDrawing() {
        withoutTheDatabase(() -> drawingCommands.addStroke(gm, sessionId, mapId,
                new AddStrokeCommand("#123456", 3, List.of(10.0, 10.0, 50.0, 60.0), null, null)));
    }

    @Test
    void aNoteMadeAndMoved() {
        UUID note = UUID.randomUUID();
        noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(note, "Trap", 70, 70)); // checks its id is new
        withoutTheDatabase(() -> noteCommands.moveNote(gm, sessionId, mapId,
                new MoveNoteCommand(note, 140, 140, true)));
    }

    @Test
    void aChangeOfHitPoints() {
        withoutTheDatabase(() -> sheets.setCurrentHp(gm, sessionId, orc, new SetCurrentHpRequest(null, 10)));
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
        assertThat(state.writeNow(sessionId)).isTrue();

        assertThat(jdbc.queryForObject("select x from token where id = ?", Double.class, orc)).isEqualTo(210);
        assertThat(sql.statements()).filteredOn(statement -> statement.startsWith("insert into token ")).hasSize(1);
    }
}
