package se.eris.rrpg.remoterpg.repository;

import org.springframework.stereotype.Repository;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** The notes on the campaigns' maps (see {@link PlayRepository}). */
@Repository
public class NoteRepository extends PlayRepository<Note> {

    private static final Comparator<Note> MADE = Comparator.comparing(Note::getCreatedAt).thenComparing(Note::getId);

    public NoteRepository(PlayState state) {
        super(state, Kinds.NOTE);
    }

    public List<Note> findByMapIdOrderByCreatedAt(UUID mapId) {
        return onMap(mapId, MADE);
    }

    public List<Note> findBySessionId(UUID sessionId) {
        return inCampaign(sessionId, MADE);
    }

    public Optional<Note> findByIdAndMapId(UUID id, UUID mapId) {
        return onMap(id, mapId, Note::getMapId);
    }

    public long countByMapId(UUID mapId) {
        return countOnMap(mapId);
    }
}
