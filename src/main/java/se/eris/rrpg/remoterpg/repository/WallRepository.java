package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.Wall;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface WallRepository extends JpaRepository<Wall, UUID> {

    List<Wall> findByMapIdOrderByCreatedAt(UUID mapId);

    /** Every one of the campaign's, on any map; for the board caches. */
    List<Wall> findBySessionId(UUID sessionId);

    Optional<Wall> findByIdAndMapId(UUID id, UUID mapId);

    long countByMapId(UUID mapId);

    /** The walls that belong to an object, see {@link Wall#getObjectId()}. */
    List<Wall> findByObjectIdOrderByCreatedAt(UUID objectId);
}
