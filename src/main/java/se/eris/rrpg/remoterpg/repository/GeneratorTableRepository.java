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

    /** The bytes of the project's tables together. */
    @Query("select coalesce(sum(octet_length(t.content)), 0) from GeneratorTable t where t.projectId = :projectId")
    long bytesIn(@Param("projectId") UUID projectId);

    /**
     * How large the project's tables count as together, where what matters is the memory they take once read: a twelfth
     * of the bytes that is at the most, or the bytes of their text when that is more, as it is for long texts. A table
     * of usual rows counts as about its text, and one of short rows as up to four times that, or more when its results
     * are mostly {@code $} parts.
     * <p>
     * Read, an object takes at most about 150 bytes besides its texts, and a text about 140 besides its characters: 70
     * for each quote around it. A result is kept in the parts its {@code $1}, <code>${...}</code> and {@code $[...]}
     * divide it into, which take at most about 140 for each {@code $}. The tables are stored without spaces, and a
     * quote within a text has a backslash before it, so an object begins with <code>{"</code> or is <code>{}</code>.
     * The numbers are measured ({@code TableMemoryTests}). A table still to be fixed is not read, so it counts as its
     * text.
     */
    @Query("""
            select coalesce(sum(case when t.problem is null then greatest(octet_length(t.content), (
                    octet_length(t.content)
                    + 70L * (octet_length(t.content) - octet_length(replace(t.content, '"', '')))
                    + 140L * (octet_length(t.content) - octet_length(replace(t.content, '$', '')))
                    + 75L * (octet_length(t.content) - octet_length(replace(t.content, '{"', '')))
                    + 75L * (octet_length(t.content) - octet_length(replace(t.content, '{}', '')))) / 12L)
                else octet_length(t.content) end), 0)
            from GeneratorTable t where t.projectId = :projectId""")
    long sizeOnceRead(@Param("projectId") UUID projectId);

    /** The bytes of those of the project's tables with these names together. */
    @Query("select coalesce(sum(octet_length(t.content)), 0) from GeneratorTable t where t.projectId = :projectId"
            + " and t.name in :names")
    long bytesOf(@Param("projectId") UUID projectId, @Param("names") Collection<String> names);

    long countByProjectId(UUID projectId);

    /** How much of a table's problem the list has. */
    int PROBLEM_LISTED = 200;

    /** A table without its content, for the list of them; its problem is cut a character past what is shown of it. */
    record Listed(String name, Instant updatedAt, @Nullable String problem) {
    }

    /** The project's tables by name, without reading their content. */
    @Query("select new se.eris.rrpg.remoterpg.repository.GeneratorTableRepository$Listed(t.name, t.updatedAt,"
            + " substring(t.problem, 1, " + (PROBLEM_LISTED + 1) + ")) from GeneratorTable t"
            + " where t.projectId = :projectId order by t.name")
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
