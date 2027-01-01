package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.ActNowCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.security.LoginDetails;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.SafetyCards;
import se.eris.rrpg.remoterpg.service.SheetRolls;
import se.eris.rrpg.remoterpg.service.TableSignals;
import se.eris.rrpg.remoterpg.service.DragSnapshots;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.ClockCommands;
import se.eris.rrpg.remoterpg.service.HandoutCommands;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.StairsCommands;
import se.eris.rrpg.remoterpg.service.StoredPositions.Kind;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TravelMaps;
import se.eris.rrpg.remoterpg.service.PartyPeople;
import se.eris.rrpg.remoterpg.service.TravelParties;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * A drag of a token, note or object, one move at a time: a move too soon after the last is dropped; one under way is
 * relayed from memory when it can be, else stored; each that went out is kept as the drag's latest.
 */
class BoardMessageDragTests {

    private final TokenCommands tokens = mock(TokenCommands.class);
    private final NoteCommands notes = mock(NoteCommands.class);
    private final ObjectCommands objects = mock(ObjectCommands.class);
    private final BoardEventPublisher publisher = mock(BoardEventPublisher.class);
    private final DragSnapshots snapshots = mock(DragSnapshots.class);
    private final UnfinishedDrags unfinished = mock(UnfinishedDrags.class);
    private final AbandonedDrags abandoned = mock(AbandonedDrags.class);
    private final CommandThrottles throttles = mock(CommandThrottles.class);
    private final CombatTracker combats = mock(CombatTracker.class);
    /** A clock the test moves by hand, for the pace of a drag's moves. */
    private long now = 1_000_000;
    private final DragRelays drags = new DragRelays(() -> now);
    private final BoardMessageController controller = new BoardMessageController(tokens, mock(BoardSettings.class),
            mock(TurnTracker.class), notes, objects, mock(StairsCommands.class), mock(FloorCommands.class), mock(WallCommands.class),
            mock(DrawingCommands.class), mock(UndoService.class), mock(MapService.class), mock(CampaignMembers.class),
            mock(PresenceService.class), publisher, mock(DiceRolls.class), mock(ParticipantSockets.class),
            drags, snapshots, unfinished, mock(GmViewRequests.class),
            throttles, combats, mock(SheetRolls.class),
            mock(HandoutCommands.class), new TableSignals(), mock(SafetyCards.class), mock(ClockCommands.class),
            abandoned, mock(TravelMaps.class), mock(TravelParties.class), mock(PartyPeople.class));

    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);
    private final Consumer<BoardEvent> toCampaign = mock();

    BoardMessageDragTests() {
        when(publisher.to(sessionId)).thenReturn(toCampaign);
    }

    /** Each adds to the fight's log, a player's too. */
    @Test
    void aFightsCommandsTooFastAreRefused_beforeAnythingIsDone() {
        doThrow(new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many")).when(throttles)
                .logged(gm.participantId());

        refused(() -> controller.holdTurn(sessionId, mapId, new CombatEntryCommand(null), gm),
                HttpStatus.TOO_MANY_REQUESTS, "Too many");
        refused(() -> controller.actNow(sessionId, mapId, new ActNowCommand(UUID.randomUUID(), false), gm),
                HttpStatus.TOO_MANY_REQUESTS, "Too many");

        verifyNoInteractions(combats, publisher);
    }

    @Test
    void aNoteMovedUnderWayIsRelayedFromMemory_notStored() {
        UUID note = UUID.randomUUID();
        MoveNoteCommand move = new MoveNoteCommand(note, 10, 20, false);
        BoardEvent relayed = BoardEvent.skillsChanged(List.of(), false);
        when(snapshots.relayNote(gm, sessionId, mapId, move)).thenReturn(relayed);

        controller.moveNote(sessionId, mapId, move, "tab-1", gm);

        verify(publisher).publish(sessionId, relayed);
        verify(notes, never()).moveNote(any(), any(), any(), any());
        verify(unfinished).moved(gm.participantId(), note, Kind.NOTE, sessionId, mapId, "tab-1", false);
    }

    @Test
    void aNoteDroppedIsStored() {
        UUID note = UUID.randomUUID();
        MoveNoteCommand drop = new MoveNoteCommand(note, 10, 20, true);
        BoardEvent stored = BoardEvent.skillsChanged(List.of(), true);
        when(notes.moveNote(gm, sessionId, mapId, drop)).thenReturn(stored);

        controller.moveNote(sessionId, mapId, drop, "tab-1", gm);

        verify(toCampaign).accept(stored);
        verify(unfinished).moved(gm.participantId(), note, Kind.NOTE, sessionId, mapId, "tab-1", true);
    }

    /** Moving an object may move what stands on it too: every event the move made goes out. */
    @Test
    void anObjectDroppedIsStored_withEverythingItsMoveChanged() {
        UUID object = UUID.randomUUID();
        MoveObjectCommand drop = new MoveObjectCommand(object, 10, 20, 90, true);
        BoardEvent moved = BoardEvent.skillsChanged(List.of(), true);
        BoardEvent alsoMoved = BoardEvent.skillsChanged(List.of(), false);
        when(objects.moveObject(gm, sessionId, mapId, drop)).thenReturn(List.of(moved, alsoMoved));

        controller.moveObject(sessionId, mapId, drop, "tab-2", gm);

        verify(toCampaign).accept(moved);
        verify(toCampaign).accept(alsoMoved);
        verify(unfinished).moved(gm.participantId(), object, Kind.OBJECT, sessionId, mapId, "tab-2", true);
    }

    @Test
    void anObjectMovedUnderWayIsRelayedFromMemory() {
        UUID object = UUID.randomUUID();
        MoveObjectCommand move = new MoveObjectCommand(object, 10, 20, 0, false);
        BoardEvent relayed = BoardEvent.skillsChanged(List.of(), false);
        when(snapshots.relayObject(gm, sessionId, mapId, move)).thenReturn(relayed);

        controller.moveObject(sessionId, mapId, move, "tab-2", gm);

        verify(publisher).publish(sessionId, relayed);
        verifyNoInteractions(objects);
        verify(unfinished).moved(gm.participantId(), object, Kind.OBJECT, sessionId, mapId, "tab-2", false);
    }

    /** Faster than the app sends them: the move in between goes nowhere, and is not the drag's latest either. */
    @Test
    void aMoveTooSoonAfterTheLastIsDropped_butTheDropIsNot() {
        UUID token = UUID.randomUUID();
        MoveTokenCommand first = new MoveTokenCommand(token, 1, 1, null, false);
        when(snapshots.relayToken(gm, sessionId, mapId, first)).thenReturn(BoardEvent.skillsChanged(List.of(), false));
        controller.moveToken(sessionId, mapId, first, "tab-1", gm);

        now += DragRelays.MIN_INTERVAL_MS - 1;
        controller.moveToken(sessionId, mapId, new MoveTokenCommand(token, 2, 2, null, false), "tab-1", gm);
        verify(snapshots, never()).relayToken(gm, sessionId, mapId, new MoveTokenCommand(token, 2, 2, null, false));
        verify(publisher, times(1)).publish(any(), any());
        verify(unfinished, times(1)).moved(any(), any(), any(), any(), any(), any(), anyBoolean());

        MoveTokenCommand drop = new MoveTokenCommand(token, 3, 3, null, true);
        BoardEvent stored = BoardEvent.skillsChanged(List.of(), true);
        when(tokens.moveToken(gm, sessionId, mapId, drop)).thenReturn(stored);
        controller.moveToken(sessionId, mapId, drop, "tab-1", gm);
        verify(toCampaign).accept(stored);
        verify(unfinished).moved(gm.participantId(), token, Kind.TOKEN, sessionId, mapId, "tab-1", true);
    }

    /**
     * A move of something that is not there (an id made up), refused by the service: the pace of its drag is not kept,
     * so such ids do not pile up, and the next move is not held back by it.
     */
    @Test
    void aRefusedMoveLeavesNoPaceBehind() {
        UUID unknown = UUID.randomUUID();
        MoveTokenCommand move = new MoveTokenCommand(unknown, 1, 1, null, false);
        when(tokens.moveToken(gm, sessionId, mapId, move)).thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND,
                "Token not found"));

        refused(() -> controller.moveToken(sessionId, mapId, move, "tab-1", gm),
                HttpStatus.NOT_FOUND, "Token not found");

        assertThat(drags.tracked()).isZero();
        verifyNoInteractions(unfinished);
    }

    /**
     * A final move refused (the GM paused the players while a player dragged, say): the drag, if one is under way, is
     * put right at once, so the others stop showing the PC where its last position under way took it.
     */
    @Test
    void aRefusedDropPutsTheDragRightAtOnce() {
        UUID pc = UUID.randomUUID();
        MoveTokenCommand drop = new MoveTokenCommand(pc, 1, 1, null, true);
        when(tokens.moveToken(gm, sessionId, mapId, drop)).thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN,
                "The game master has paused the players' moves"));

        refused(() -> controller.moveToken(sessionId, mapId, drop, "tab-1", gm),
                HttpStatus.FORBIDDEN, "paused the players' moves");

        verify(abandoned).refused(gm.participantId(), pc);
    }

    /** What the refusal says reaches the client even when putting the drag right fails. */
    @Test
    void aRefusedMoveStillSaysWhy_whenPuttingTheDragRightFails() {
        MoveNoteCommand move = new MoveNoteCommand(UUID.randomUUID(), 10, 20, true);
        when(notes.moveNote(gm, sessionId, mapId, move)).thenThrow(new ResponseStatusException(
                HttpStatus.FORBIDDEN, "Only the game master can do that"));
        doThrow(new IllegalStateException("gone")).when(abandoned).refused(any(), any());

        refused(() -> controller.moveNote(sessionId, mapId, move, "tab-1", gm),
                HttpStatus.FORBIDDEN, "Only the game master");
    }

    /** As one the relay refuses, for a note. */
    @Test
    void aMoveTheRelayRefusesLeavesNoPaceBehind() {
        MoveNoteCommand move = new MoveNoteCommand(UUID.randomUUID(), 10, 20, false);
        when(snapshots.relayNote(gm, sessionId, mapId, move)).thenThrow(new ResponseStatusException(
                HttpStatus.FORBIDDEN, "Only the game master can do that"));

        refused(() -> controller.moveNote(sessionId, mapId, move, "tab-1", gm),
                HttpStatus.FORBIDDEN, "Only the game master");

        assertThat(drags.tracked()).isZero();
    }

    /** By who is signed in, not by the place: the same for all their campaigns, and for a visitor in their place. */
    @Test
    void offersOfACampaignAreCountedForTheUserSignedIn() {
        UUID signedIn = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        UsernamePasswordAuthenticationToken login =
                UsernamePasswordAuthenticationToken.authenticated(gm, null, List.of());

        controller.offerOwnership(sessionId, other, gm, login);
        verify(throttles, never()).offered(any());

        login.setDetails(new LoginDetails(new UserAccess.KeptWith(signedIn, 0), null, 0, signedIn, null));
        controller.offerOwnership(sessionId, other, gm, login);
        verify(throttles).offered(signedIn);
    }
}
