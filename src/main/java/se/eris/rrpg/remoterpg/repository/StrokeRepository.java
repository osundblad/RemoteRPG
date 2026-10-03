package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.Stroke;

import java.util.List;
import java.util.UUID;

public interface StrokeRepository extends JpaRepository<Stroke, UUID> {

    List<Stroke> findBySessionIdOrderByCreatedAt(UUID sessionId);

    long deleteByIdAndSessionId(UUID id, UUID sessionId);

    long deleteBySessionId(UUID sessionId);

    long deleteBySessionIdAndPlayerDrawnTrue(UUID sessionId);

    long countBySessionIdAndPlayerDrawnTrue(UUID sessionId);

    long countBySessionId(UUID sessionId);
}
