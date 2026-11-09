package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;

import java.util.List;
import java.util.UUID;

public interface HitLocationTableRepository extends JpaRepository<HitLocationTable, UUID> {

    List<HitLocationTable> findBySessionIdOrderBySortOrder(UUID sessionId);
}
