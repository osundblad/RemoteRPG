package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import se.eris.rrpg.remoterpg.domain.MapObject;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface MapObjectRepository extends JpaRepository<MapObject, UUID> {

    /** The map's objects in drawing order: the bottom one first. */
    List<MapObject> findByMapIdOrderByStackOrderAscCreatedAtAsc(UUID mapId);

    /** Every one of the campaign's, on any map; for the board caches. */
    List<MapObject> findBySessionId(UUID sessionId);

    Optional<MapObject> findByIdAndMapId(UUID id, UUID mapId);

    long countByMapId(UUID mapId);

    @Query("select coalesce(max(o.stackOrder), 0) from MapObject o where o.mapId = :mapId")
    int maxStackOrder(UUID mapId);
}
