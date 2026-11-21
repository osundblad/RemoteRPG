package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.FogState;

import java.util.Optional;
import java.util.UUID;

public interface FogStateRepository extends JpaRepository<FogState, UUID> {

    /** Which write of the map's fog state is stored (see {@link FogState#getVersion()}); none without a row. */
    @Query("select f.version from FogState f where f.mapId = :mapId")
    Optional<Long> versionOf(@Param("mapId") UUID mapId);
}
