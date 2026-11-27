package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface GeneratorTableRepository extends JpaRepository<GeneratorTable, UUID> {

    List<GeneratorTable> findByProjectIdOrderByNameAsc(UUID projectId);

    Optional<GeneratorTable> findByProjectIdAndName(UUID projectId, String name);

    /** Whether the project has a table of that name, without reading it. */
    boolean existsByProjectIdAndName(UUID projectId, String name);

    /** The names of the project's tables, without reading their content. */
    @Query("select t.name from GeneratorTable t where t.projectId = :projectId")
    List<String> findNamesByProjectId(@Param("projectId") UUID projectId);

    long countByProjectId(UUID projectId);
}
