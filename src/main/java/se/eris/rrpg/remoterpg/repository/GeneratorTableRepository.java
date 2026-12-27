package se.eris.rrpg.remoterpg.repository;

import org.jspecify.annotations.Nullable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.GeneratorTable;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface GeneratorTableRepository extends JpaRepository<GeneratorTable, UUID> {

    List<GeneratorTable> findByProjectIdOrderByNameAsc(UUID projectId);

    /** A table as stored. */
    record Stored(String name, @Nullable String content, @Nullable String problem) {
    }

    /**
     * The project's tables by name, as the database has them now: a transaction that has read them as entities before
     * would get those again, whatever was changed since.
     */
    @Query("select new se.eris.rrpg.remoterpg.repository.GeneratorTableRepository$Stored(t.name, t.content, t.problem)"
            + " from GeneratorTable t where t.projectId = :projectId order by t.name")
    List<Stored> findStoredByProjectId(@Param("projectId") UUID projectId);

    /** A table without its content, for the list of them. */
    record Listed(String name, Instant updatedAt, @Nullable String problem) {
    }

    /** The project's tables by name, without reading their content. */
    @Query("select new se.eris.rrpg.remoterpg.repository.GeneratorTableRepository$Listed(t.name, t.updatedAt,"
            + " t.problem) from GeneratorTable t where t.projectId = :projectId order by t.name")
    List<Listed> findListedByProjectId(@Param("projectId") UUID projectId);

    Optional<GeneratorTable> findByProjectIdAndName(UUID projectId, String name);

    List<GeneratorTable> findByProjectIdAndNameIn(UUID projectId, Collection<String> names);

    /** Whether the project has a table of that name, without reading it. */
    boolean existsByProjectIdAndName(UUID projectId, String name);

    /** The names of the project's tables, without reading their content. */
    @Query("select t.name from GeneratorTable t where t.projectId = :projectId")
    List<String> findNamesByProjectId(@Param("projectId") UUID projectId);

    /** How many tables each of these projects has; those with none are left out. */
    @Query("select new se.eris.rrpg.remoterpg.repository.InProject(t.projectId, count(t)) from GeneratorTable t"
            + " where t.projectId in :projectIds group by t.projectId")
    List<InProject> countByProjectIds(@Param("projectIds") Collection<UUID> projectIds);
}
