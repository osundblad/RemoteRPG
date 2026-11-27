package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.ws.PresenceService;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * What the server keeps of a campaign or a member in memory only (presence, the dice log, what may be undone) is
 * forgotten once their deletion is committed: a deletion that fails leaves a campaign or member that is still there
 * with all of it.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class MemoryAfterDeletionTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    DiceRolls dice;
    @Autowired
    PresenceService presence;
    @Autowired
    NoteCommands notes;
    @Autowired
    UndoService undo;
    @Autowired
    PlatformTransactionManager transactions;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID undoId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Kept in memory", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        SessionInfo joined = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
        presence.ping(sessionId, gm.participantId());
        presence.ping(sessionId, player.participantId());
        dice.roll(gm, sessionId, new RollCommand("d6", false, null, false, null, null, null));
        UUID mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        UUID noteId = UUID.randomUUID();
        notes.addNote(gm, sessionId, mapId, new AddNoteCommand(noteId, "Trap", 70, 70));
        undoId = UUID.randomUUID();
        notes.removeNote(gm, sessionId, mapId, new RemoveNoteCommand(noteId, undoId));
    }

    /** Runs {@code work} in a transaction that then fails, rolling it back. */
    private void inFailingTransaction(Runnable work) {
        assertThatThrownBy(() -> new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            work.run();
            throw new IllegalStateException("The commit fails");
        })).hasMessage("The commit fails");
    }

    @Test
    void aDeletedCampaign_forgetsItsPresenceRollsAndUndo() {
        sessions.deleteCampaign(sessionId);

        assertThat(presence.presenceOf(sessionId, gm.participantId())).isEqualTo(Presence.DISCONNECTED);
        assertThat(dice.visibleTo(gm, sessionId, false)).isEmpty();
        assertThatThrownBy(() -> undo.restore(gm, sessionId, new RestoreCommand(undoId)))
                .hasMessageContaining("Too late to undo that");
    }

    @Test
    void aCampaignWhoseDeletionFails_keepsItsPresenceRollsAndUndo() {
        inFailingTransaction(() -> sessions.deleteCampaign(sessionId));

        assertThat(presence.presenceOf(sessionId, gm.participantId())).isEqualTo(Presence.CONNECTED);
        assertThat(dice.visibleTo(gm, sessionId, false)).hasSize(1);
        assertThat(undo.restore(gm, sessionId, new RestoreCommand(undoId))).hasSize(1);
    }

    @Test
    void aRemovedMember_isForgottenByPresence_unlessTheRemovalFails() {
        inFailingTransaction(() -> members.removeParticipant(gm, sessionId, player.participantId()));
        assertThat(presence.presenceOf(sessionId, player.participantId())).isEqualTo(Presence.CONNECTED);

        members.removeParticipant(gm, sessionId, player.participantId());
        assertThat(presence.presenceOf(sessionId, player.participantId())).isEqualTo(Presence.DISCONNECTED);
    }
}
