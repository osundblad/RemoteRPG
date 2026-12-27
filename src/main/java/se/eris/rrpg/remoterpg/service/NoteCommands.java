package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.UUID;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * The GM's notes on a map.
 */
@Service
@Transactional
public class NoteCommands {

    private final BoardAccess access;
    private final NoteRepository notes;
    /** The drags under way, whose steps are relayed without reading the database. */
    private final DragSnapshots drags;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;
    private final MapRoom room;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public NoteCommands(BoardAccess access, NoteRepository notes, UndoStash undo, DragSnapshots drags, MapRoom room,
                        Limits limits) {
        this.limits = limits;
        this.drags = drags;
        this.room = room;
        this.access = access;
        this.notes = notes;
        this.undo = undo;
    }

    /** Places a new booklet on the map. The client supplies the id so it can open the editor immediately. */
    public BoardEvent addNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddNoteCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        if (cmd.id() == null) {
            throw Errors.badRequest("Note id is required");
        }
        requireNewId(notes, undo, cmd.id(), "Note already exists");
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        room.requireNoteRoom(mapId, 1);
        String title = noteTitle(cmd.title());
        limits.requireLength(Limit.TITLE_LENGTH, "Note title", title, null);
        Note note = notes.save(new Note(cmd.id(), sessionId, mapId, title, cmd.x(), cmd.y()));
        return BoardEvent.noteAdded(mapId, NoteDto.from(note));
    }

    public BoardEvent moveNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MoveNoteCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        Note note = note(mapId, cmd.noteId());
        if (cmd.done()) {
            note.setX(cmd.x());
            note.setY(cmd.y());
            notes.save(note);
        }
        // In-flight drag updates are only relayed; mutating the managed entity would flush them to the database.
        NoteDto moved = NoteDto.from(note).placed(cmd.x(), cmd.y());
        if (cmd.done()) {
            drags.forget(actor, note.getId());
        } else {
            // The rest of the drag is relayed from this, without the database (see DragSnapshots).
            drags.remember(actor, sessionId, mapId, note.getId(), NoteDto.from(note));
        }
        return BoardEvent.noteMoved(mapId, moved, cmd.done());
    }

    /** Sets a note's title, its player and GM Markdown sections, and whether the players can see it yet. */
    public BoardEvent updateNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UpdateNoteCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        Note note = note(mapId, cmd.noteId());
        boolean playersKnew = note.isRevealed();
        String title = noteTitle(cmd.title());
        String playerText = noteText(cmd.playerText());
        String gmText = noteText(cmd.gmText());
        limits.requireLength(Limit.TITLE_LENGTH, "Note title", title, note.getTitle());
        limits.requireLength(Limit.NOTE_TEXT_LENGTH, "Note text", playerText, note.getPlayerText());
        limits.requireLength(Limit.NOTE_TEXT_LENGTH, "Note text", gmText, note.getGmText());
        note.setTitle(title);
        note.setPlayerText(playerText);
        note.setGmText(gmText);
        note.setRevealed(cmd.revealed());
        return BoardEvent.noteUpdated(mapId, NoteDto.from(notes.save(note)), playersKnew);
    }

    public BoardEvent removeNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemoveNoteCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        Note note = note(mapId, cmd.noteId());
        notes.delete(note);
        undo.keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.notes.add(note));
        return BoardEvent.noteRemoved(mapId, note.getId(), note.isRevealed());
    }

    /** The note on the map; 400 without an id, 404 when there is none. */
    private Note note(UUID mapId, UUID noteId) {
        return requireOnMap(notes, noteId, mapId, "Note");
    }
}
