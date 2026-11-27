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

    public NoteCommands(BoardAccess access, NoteRepository notes, UndoStash undo, DragSnapshots drags) {
        this.drags = drags;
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
        // Any note at all, on any map of any campaign: saving with a taken id would overwrite that note and move it here.
        if (notes.existsById(cmd.id())) {
            throw Errors.badRequest("Note already exists");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        if (notes.countByMapId(mapId) >= MAX_NOTES_PER_MAP) {
            throw Errors.badRequest("Too many notes");
        }
        Note note = notes.save(new Note(cmd.id(), sessionId, mapId, noteTitle(cmd.title()), cmd.x(), cmd.y()));
        return BoardEvent.noteAdded(mapId, NoteDto.from(note));
    }

    public BoardEvent moveNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MoveNoteCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        if (cmd.noteId() == null) {
            throw Errors.badRequest("Note id is required");
        }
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
        if (cmd.noteId() == null) {
            throw Errors.badRequest("Note id is required");
        }
        Note note = note(mapId, cmd.noteId());
        note.setTitle(noteTitle(cmd.title()));
        note.setPlayerText(noteText(cmd.playerText()));
        note.setGmText(noteText(cmd.gmText()));
        note.setRevealed(cmd.revealed());
        return BoardEvent.noteUpdated(mapId, NoteDto.from(notes.save(note)));
    }

    public BoardEvent removeNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemoveNoteCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        if (cmd.noteId() == null) {
            throw Errors.badRequest("Note id is required");
        }
        Note note = note(mapId, cmd.noteId());
        notes.delete(note);
        undo.keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.notes.add(note));
        return BoardEvent.noteRemoved(mapId, note.getId());
    }

    /** The note on the map; 404 when there is none. */
    private Note note(UUID mapId, UUID noteId) {
        return notes.findByIdAndMapId(noteId, mapId).orElseThrow(() -> Errors.notFound("Note not found"));
    }
}
