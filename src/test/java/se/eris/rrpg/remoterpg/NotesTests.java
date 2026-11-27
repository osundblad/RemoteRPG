package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** GM-authored notes on a map: visibility, redaction and the GM-only commands. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class NotesTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    NoteCommands noteCommands;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Notes campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo playerInfo = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(playerInfo.participantId(), sessionId, Role.PLAYER);
    }

    private UUID addNote() {
        return noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(UUID.randomUUID(), "Secret door", 40, 60))
                .note().id();
    }

    private List<NoteDto> notesOf(ParticipantPrincipal who) {
        return snapshots.snapshot(who, sessionId).maps().stream()
                .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow()
                .notes();
    }

    @Test
    void aNewNoteIsHiddenFromPlayersUntilRevealed() {
        UUID note = addNote();

        assertThat(notesOf(gm)).extracting(NoteDto::id).containsExactly(note);
        assertThat(notesOf(player)).isEmpty();

        noteCommands.updateNote(gm, sessionId, mapId,
                new UpdateNoteCommand(note, "Secret door", "There is a hidden door here.", "DC 15 to find", true));

        assertThat(notesOf(player)).extracting(NoteDto::id).containsExactly(note);
    }

    @Test
    void playersNeverSeeTheGmSection() {
        UUID note = addNote();
        noteCommands.updateNote(gm, sessionId, mapId,
                new UpdateNoteCommand(note, "Secret door", "A hidden door.", "Trapped!", true));

        NoteDto forGm = notesOf(gm).getFirst();
        NoteDto forPlayer = notesOf(player).getFirst();
        assertThat(forGm.gmText()).isEqualTo("Trapped!");
        assertThat(forGm.playerText()).isEqualTo("A hidden door.");
        assertThat(forPlayer.gmText()).isNull();
        assertThat(forPlayer.playerText()).isEqualTo("A hidden door.");
    }

    @Test
    void movePersistsOnlyWhenDone() {
        UUID note = addNote();
        noteCommands.moveNote(gm, sessionId, mapId, new MoveNoteCommand(note, 10, 10, false));
        assertThat(notesOf(gm).getFirst().x()).isEqualTo(40); // in-flight update is not persisted

        noteCommands.moveNote(gm, sessionId, mapId, new MoveNoteCommand(note, 123, 456, true));
        assertThat(notesOf(gm).getFirst().x()).isEqualTo(123);
        assertThat(notesOf(gm).getFirst().y()).isEqualTo(456);
    }

    @Test
    void aNoteCannotBeAddedWithTheIdOfANoteInAnotherCampaign_whichItWouldOtherwiseTakeOver() {
        UUID theirs = addNote();
        noteCommands.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(theirs, "Secret door", "", "Behind the shelf", true));
        SessionInfo mine = sessions.create(new CreateSessionRequest("Another campaign", "Mallory"));
        var otherGm = new ParticipantPrincipal(mine.participantId(), mine.sessionId(), Role.GM);
        UUID myMap = snapshots.snapshot(otherGm, mine.sessionId()).maps().getFirst().id();

        assertThatThrownBy(() -> noteCommands.addNote(otherGm, mine.sessionId(), myMap,
                new AddNoteCommand(theirs, "Mine now", 1, 1)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        // The note stays where it was, as it was.
        assertThat(notesOf(gm)).singleElement().satisfies(note -> {
            assertThat(note.title()).isEqualTo("Secret door");
            assertThat(note.gmText()).isEqualTo("Behind the shelf");
        });
    }

    @Test
    void theGmRemovesANote() {
        UUID note = addNote();
        noteCommands.removeNote(gm, sessionId, mapId, new RemoveNoteCommand(note));
        assertThat(notesOf(gm)).isEmpty();
    }

    @Test
    void aBlankTitleBecomesADefault() {
        UUID note = noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(UUID.randomUUID(), "   ", 0, 0)).note().id();
        assertThat(notesOf(gm)).filteredOn(n -> n.id().equals(note)).first()
                .extracting(NoteDto::title).isEqualTo("Note");
    }

    @Test
    void playersCannotAddMoveEditOrRemoveNotes() {
        UUID note = addNote();
        assertThatThrownBy(() -> noteCommands.addNote(player, sessionId, mapId,
                new AddNoteCommand(UUID.randomUUID(), "Mine", 0, 0)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> noteCommands.moveNote(player, sessionId, mapId, new MoveNoteCommand(note, 1, 1, true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> noteCommands.updateNote(player, sessionId, mapId,
                new UpdateNoteCommand(note, "Hacked", "", "", true)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> noteCommands.removeNote(player, sessionId, mapId, new RemoveNoteCommand(note)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void anAlreadyRevealedNoteThatIsHiddenAgainDisappearsFromPlayers() {
        UUID note = addNote();
        noteCommands.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(note, "T", "p", "g", true));
        assertThat(notesOf(player)).hasSize(1);

        noteCommands.updateNote(gm, sessionId, mapId, new UpdateNoteCommand(note, "T", "p", "g", false));
        assertThat(notesOf(player)).isEmpty();
    }
}
