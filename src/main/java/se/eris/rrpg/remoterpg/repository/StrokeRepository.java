package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.Stroke;

import java.util.List;
import java.util.UUID;

public interface StrokeRepository extends JpaRepository<Stroke, UUID> {

    List<Stroke> findByMapIdOrderByCreatedAt(UUID mapId);

    /** Every one of the campaign's, on any map; for the board caches. */
    List<Stroke> findBySessionId(UUID sessionId);

    List<Stroke> findByMapIdAndAuthorParticipantId(UUID mapId, UUID authorParticipantId);

    long deleteByIdAndMapId(UUID id, UUID mapId);

    long deleteByIdAndMapIdAndPlayerDrawnTrue(UUID id, UUID mapId);

    long deleteByMapId(UUID mapId);

    long deleteByMapIdAndPlayerDrawnTrue(UUID mapId);

    long countByMapId(UUID mapId);

    long countByMapIdAndPlayerDrawnTrue(UUID mapId);
}
