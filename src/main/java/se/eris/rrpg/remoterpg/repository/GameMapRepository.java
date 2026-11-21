package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.GameMap;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface GameMapRepository extends JpaRepository<GameMap, UUID> {

    List<GameMap> findBySessionIdOrderBySortOrder(UUID sessionId);

    Optional<GameMap> findByIdAndSessionId(UUID id, UUID sessionId);

    List<GameMap> findBySessionIdAndMapImageId(UUID sessionId, UUID mapImageId);

    long countBySessionId(UUID sessionId);

    /**
     * Takes the map's fog turn until the transaction ends: locks its row, so that changes to its fog of war follow one
     * another (see {@code FogService#lockedContext}). {@code for no key update}, so that adding tokens, walls and the
     * like to the map (which only lock its key) does not wait. Gives the map's id, or nothing when there is no such map.
     */
    @Query(value = "select id from game_map where id = :id for no key update", nativeQuery = true)
    Optional<UUID> lockForFog(@Param("id") UUID id);
}
