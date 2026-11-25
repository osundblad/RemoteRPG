package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** What a drag under way is relayed from, how long it is kept, and what makes it out of date. */
class DragSnapshotsUnitTests {

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final FogService fog = mock(FogService.class);
    private final DragSnapshots drags = new DragSnapshots(fog, now::get);
    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);
    private final NoteDto note = new NoteDto(UUID.randomUUID(), "Clue", "", "", 70, 70, false);

    private BoardEvent step() {
        return drags.relayNote(gm, sessionId, mapId, new MoveNoteCommand(note.id(), 80, 70, false));
    }

    @Test
    void aDragThatPausesTooLongIsCheckedAgain() {
        drags.remember(gm, sessionId, mapId, note.id(), note);

        now.addAndGet(DragSnapshots.FORGET_AFTER_MS);
        assertThat(step()).isNotNull(); // each position keeps it going
        now.addAndGet(DragSnapshots.FORGET_AFTER_MS);
        assertThat(step()).isNotNull();
        now.addAndGet(DragSnapshots.FORGET_AFTER_MS + 1);
        assertThat(step()).isNull();

        drags.sweep();
        assertThat(drags.remembered()).isZero();
    }

    @Test
    void whereADragEndsIsAlwaysChecked() {
        drags.remember(gm, sessionId, mapId, note.id(), note);
        assertThat(drags.relayNote(gm, sessionId, mapId, new MoveNoteCommand(note.id(), 80, 70, true))).isNull();
    }

    @Test
    void anEventAboutTheItemForgetsIt_aPositionUnderWayDoesNot() {
        drags.remember(gm, sessionId, mapId, note.id(), note);

        drags.seen(sessionId, BoardEvent.noteMoved(mapId, note, false));
        assertThat(step()).isNotNull();
        drags.seen(sessionId, BoardEvent.noteUpdated(mapId, note));
        assertThat(step()).isNull();
    }

    @Test
    void aChangedMapOrChangedRulesForgetEveryDragThere() {
        drags.remember(gm, sessionId, mapId, note.id(), note);
        drags.seen(sessionId, BoardEvent.mapRemoved(UUID.randomUUID(), false));
        assertThat(step()).isNotNull();
        drags.seen(sessionId, BoardEvent.mapRemoved(mapId, false));
        assertThat(step()).isNull();

        drags.remember(gm, sessionId, mapId, note.id(), note);
        drags.seen(sessionId, BoardEvent.settingsChanged(null));
        assertThat(step()).isNull();
    }

    @Test
    void aPlayersObjectDragIsStillCheckedAgainstWhatThePlayersSee() {
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.PLAYER);
        MapObjectDto hidden = new MapObjectDto(UUID.randomUUID(), "Crate", "", null, 300, 300, 1, 1, 0, true, false,
                false, false, 1, "#808080", null, 1, null, false, null);
        when(fog.context(mapId)).thenReturn(FogContext.disabled());
        drags.remember(player, sessionId, mapId, hidden.id(), hidden);

        // Hidden from the players meanwhile: the command checks it, and refuses.
        assertThat(drags.relayObject(player, sessionId, mapId, new MoveObjectCommand(hidden.id(), 310, 300, 0, false)))
                .isNull();
    }
}
