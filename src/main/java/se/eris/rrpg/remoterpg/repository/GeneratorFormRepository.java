package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.GeneratorForm;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface GeneratorFormRepository extends JpaRepository<GeneratorForm, UUID> {

    List<GeneratorForm> findByProjectIdOrderByNameAsc(UUID projectId);

    Optional<GeneratorForm> findByProjectIdAndName(UUID projectId, String name);

    long countByProjectId(UUID projectId);
}
