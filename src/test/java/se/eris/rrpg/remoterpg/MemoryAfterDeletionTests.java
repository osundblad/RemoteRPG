package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.Presence;
import se.eris.rrpg.remoterpg.dto.SafetyCardKind;
import se.eris.rrpg.remoterpg.dto.TableSignalsDto;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.SafetyCards;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TableSignals;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.ws.PresenceService;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * What the server keeps of a campaign or a member in memory only (presence, raised hands, safety cards, the dice log,
 * what may be undone) is forgotten once their deletion is committed: a deletion that fails leaves a campaign or member
 * that is still there with all of it.
 */
@ApplicationTest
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
    TableSignals signals;
    @Autowired
    SafetyCards safetyCards;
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
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Kept in memory", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        player = made.player();
        presence.ping(sessionId, gm.participantId(), false);
        presence.ping(sessionId, player.participantId(), false);
        signals.raiseHand(player, sessionId, true);
        safetyCards.play(player, sessionId, SafetyCardKind.SKIP);
        dice.roll(gm, sessionId, new RollCommand("d6", false, null, false, null, null, null));
        UUID mapId = board(snapshots, gm, sessionId).maps().getFirst().id();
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
        assertThat(signals.of(sessionId)).isEqualTo(TableSignalsDto.NONE);
        assertThat(safetyCards.visibleTo(gm, sessionId)).isEmpty();
        assertThat(dice.visibleTo(gm, sessionId, false)).isEmpty();
        assertThatThrownBy(() -> undo.restore(gm, sessionId, new RestoreCommand(undoId)))
                .hasMessageContaining("Too late to bring that back");
    }

    @Test
    void aCampaignWhoseDeletionFails_keepsItsPresenceRollsAndUndo() {
        inFailingTransaction(() -> sessions.deleteCampaign(sessionId));

        assertThat(presence.presenceOf(sessionId, gm.participantId())).isEqualTo(Presence.CONNECTED);
        assertThat(signals.of(sessionId).hands()).containsExactly(player.participantId());
        assertThat(safetyCards.visibleTo(gm, sessionId)).hasSize(1);
        assertThat(dice.visibleTo(gm, sessionId, false)).hasSize(1);
        assertThat(undo.restore(gm, sessionId, new RestoreCommand(undoId))).hasSize(1);
    }

    @Test
    void aRemovedMember_isForgottenByPresence_unlessTheRemovalFails() {
        inFailingTransaction(() -> members.removeParticipant(gm, null, sessionId, player.participantId()));
        assertThat(presence.presenceOf(sessionId, player.participantId())).isEqualTo(Presence.CONNECTED);
        assertThat(signals.of(sessionId).hands()).containsExactly(player.participantId());

        members.removeParticipant(gm, null, sessionId, player.participantId());
        assertThat(presence.presenceOf(sessionId, player.participantId())).isEqualTo(Presence.DISCONNECTED);
        assertThat(signals.of(sessionId).hands()).isEmpty();
    }
}
