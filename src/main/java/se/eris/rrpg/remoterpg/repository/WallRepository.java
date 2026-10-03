package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.Wall;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface WallRepository extends JpaRepository<Wall, UUID> {

    List<Wall> findBySessionIdOrderByCreatedAt(UUID sessionId);

    Optional<Wall> findByIdAndSessionId(UUID id, UUID sessionId);

    long countBySessionId(UUID sessionId);
}
