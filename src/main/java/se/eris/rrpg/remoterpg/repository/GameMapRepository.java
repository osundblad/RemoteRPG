package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.GameMap;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface GameMapRepository extends JpaRepository<GameMap, UUID> {

    List<GameMap> findBySessionIdOrderBySortOrder(UUID sessionId);

    Optional<GameMap> findByIdAndSessionId(UUID id, UUID sessionId);

    List<GameMap> findBySessionIdAndMapImageId(UUID sessionId, UUID mapImageId);

    long countBySessionId(UUID sessionId);
}
