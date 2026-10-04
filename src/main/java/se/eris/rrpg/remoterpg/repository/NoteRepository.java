package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.Note;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface NoteRepository extends JpaRepository<Note, UUID> {

    List<Note> findByMapIdOrderByCreatedAt(UUID mapId);

    Optional<Note> findByIdAndMapId(UUID id, UUID mapId);

    long countByMapId(UUID mapId);
}
