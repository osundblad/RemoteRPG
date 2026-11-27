package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.StoredPositions;
import se.eris.rrpg.remoterpg.service.StoredPositions.Kind;
import se.eris.rrpg.remoterpg.service.TokenCommands;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Where a dragged item is stored, as the settled move that puts right a drag that ended without its final move. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class StoredPositionsTests {

    @Autowired
    SessionService sessions;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    NoteCommands noteCommands;
    @Autowired
    StoredPositions positions;

    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Stored", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
    }

    private UUID token() {
        return tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Orc", null, 100, 100, "#ff0000", null, null)).token().id();
    }

    @Test
    void aTokenIsWhereItWasStored_notWhereItsDragWent() {
        UUID orc = token();
        tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(orc, 300, 300, null, false));

        BoardEvent settled = positions.settled(sessionId, mapId, Kind.TOKEN, orc);

        assertThat(settled.type()).isEqualTo(EventType.TOKEN_MOVED);
        assertThat(settled.settled()).isTrue();
        assertThat(settled.mapId()).isEqualTo(mapId);
        assertThat(settled.token().id()).isEqualTo(orc);
        assertThat(settled.token().x()).isEqualTo(100);
        assertThat(settled.token().y()).isEqualTo(100);
    }

    @Test
    void anObjectAndANoteAreWhereTheyWereStored() {
        UUID crate = objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Crate", null, 300, 310, 1, 1, false, null, null)).object().id();
        UUID clue = UUID.randomUUID();
        noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(clue, "Clue", 70, 80));

        BoardEvent object = positions.settled(sessionId, mapId, Kind.OBJECT, crate);
        BoardEvent note = positions.settled(sessionId, mapId, Kind.NOTE, clue);

        assertThat(object.type()).isEqualTo(EventType.OBJECT_MOVED);
        assertThat(object.settled()).isTrue();
        assertThat(object.object().x()).isEqualTo(300);
        assertThat(object.object().y()).isEqualTo(310);
        assertThat(note.type()).isEqualTo(EventType.NOTE_MOVED);
        assertThat(note.settled()).isTrue();
        assertThat(note.note().x()).isEqualTo(70);
        assertThat(note.note().y()).isEqualTo(80);
    }

    @Test
    void nothingForAnItemDeletedMeanwhile_orAMapOfAnotherCampaign() {
        UUID orc = token();
        tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(orc, null));
        UUID kept = token();
        UUID otherCampaign = sessions.create(new CreateSessionRequest("Other", "GM")).sessionId();

        assertThat(positions.settled(sessionId, mapId, Kind.TOKEN, orc)).isNull();
        assertThat(positions.settled(otherCampaign, mapId, Kind.TOKEN, kept)).isNull();
        assertThat(positions.settled(sessionId, mapId, Kind.OBJECT, kept)).isNull();
    }
}
