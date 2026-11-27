package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.UUID;

/** The notes on the campaigns' maps (see {@link MapPlayRepository}). */
@Repository
public class NoteRepository extends MapPlayRepository<Note> {

    private static final Comparator<Note> MADE = made(Note::getCreatedAt, Note::getId);

    public NoteRepository(PlayState state) {
        super(state, Kinds.NOTE);
    }

    public List<Note> findByMapIdOrderByCreatedAt(UUID mapId) {
        return onMap(mapId, MADE);
    }
}
