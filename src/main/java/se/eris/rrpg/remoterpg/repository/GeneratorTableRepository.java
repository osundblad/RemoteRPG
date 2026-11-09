package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface GeneratorTableRepository extends JpaRepository<GeneratorTable, UUID> {

    List<GeneratorTable> findByProjectIdOrderByNameAsc(UUID projectId);

    Optional<GeneratorTable> findByProjectIdAndName(UUID projectId, String name);

    long countByProjectId(UUID projectId);
}
