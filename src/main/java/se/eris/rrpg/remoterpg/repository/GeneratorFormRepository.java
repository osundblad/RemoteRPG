package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.GeneratorForm;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface GeneratorFormRepository extends JpaRepository<GeneratorForm, UUID> {

    List<GeneratorForm> findByProjectIdOrderByNameAsc(UUID projectId);

    /** The bytes of the project's forms together. */
    @Query("select coalesce(sum(octet_length(f.content)), 0) from GeneratorForm f where f.projectId = :projectId")
    long bytesIn(@Param("projectId") UUID projectId);

    /** The bytes of those of the project's forms with these names together. */
    @Query("select coalesce(sum(octet_length(f.content)), 0) from GeneratorForm f where f.projectId = :projectId"
            + " and f.name in :names")
    long bytesOf(@Param("projectId") UUID projectId, @Param("names") Collection<String> names);

    long countByProjectId(UUID projectId);

    /** A form without its content, for the list of them. */
    record Listed(String name, Instant updatedAt) {
    }

    /** The project's forms by name, without reading their content. */
    @Query("select new se.eris.rrpg.remoterpg.repository.GeneratorFormRepository$Listed(f.name, f.updatedAt)"
            + " from GeneratorForm f where f.projectId = :projectId order by f.name")
    List<Listed> findListedByProjectId(@Param("projectId") UUID projectId);

    Optional<GeneratorForm> findByProjectIdAndName(UUID projectId, String name);

    List<GeneratorForm> findByProjectIdAndNameIn(UUID projectId, Collection<String> names);

    /** Whether the project has a form of that name, without reading it. */
    boolean existsByProjectIdAndName(UUID projectId, String name);

    /** The names of the project's forms, without reading their content. */
    @Query("select f.name from GeneratorForm f where f.projectId = :projectId")
    List<String> findNamesByProjectId(@Param("projectId") UUID projectId);

    /** How many forms each of these projects has; those with none are left out. */
    @Query("select new se.eris.rrpg.remoterpg.repository.InProject(f.projectId, count(f)) from GeneratorForm f"
            + " where f.projectId in :projectIds group by f.projectId")
    List<InProject> countByProjectIds(@Param("projectIds") Collection<UUID> projectIds);
}
