package se.eris.rrpg.remoterpg.repository;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.FogState;

import java.util.Optional;
import java.util.UUID;

public interface FogStateRepository extends JpaRepository<FogState, UUID> {

    /** Serialises concurrent recalculations of one session so no explored cells are lost. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select f from FogState f where f.sessionId = :sessionId")
    Optional<FogState> lockBySessionId(@Param("sessionId") UUID sessionId);
}
