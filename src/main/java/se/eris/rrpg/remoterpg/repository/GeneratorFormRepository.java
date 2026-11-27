package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.GeneratorForm;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface GeneratorFormRepository extends JpaRepository<GeneratorForm, UUID> {

    List<GeneratorForm> findByProjectIdOrderByNameAsc(UUID projectId);

    Optional<GeneratorForm> findByProjectIdAndName(UUID projectId, String name);

    /** Whether the project has a form of that name, without reading it. */
    boolean existsByProjectIdAndName(UUID projectId, String name);

    /** The names of the project's forms, without reading their content. */
    @Query("select f.name from GeneratorForm f where f.projectId = :projectId")
    List<String> findNamesByProjectId(@Param("projectId") UUID projectId);

    long countByProjectId(UUID projectId);
}
