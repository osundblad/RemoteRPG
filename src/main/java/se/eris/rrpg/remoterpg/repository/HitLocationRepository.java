package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.HitLocation;

import java.util.List;
import java.util.UUID;

public interface HitLocationRepository extends JpaRepository<HitLocation, UUID> {

    /** The hit locations of every table of the campaign, each table's in its order (the tables mixed). */
    List<HitLocation> findBySessionIdOrderBySortOrder(UUID sessionId);

    List<HitLocation> findByTableIdOrderBySortOrder(UUID tableId);
}
