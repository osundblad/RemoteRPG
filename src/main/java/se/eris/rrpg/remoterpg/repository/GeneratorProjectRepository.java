package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;

import java.util.List;
import java.util.UUID;

public interface GeneratorProjectRepository extends JpaRepository<GeneratorProject, UUID> {

    List<GeneratorProject> findByOwnerOrderByNameAsc(String owner);

    long countByOwner(String owner);

    boolean existsByOwnerAndNameIgnoreCase(String owner, String name);

    /**
     * Public projects of other owners whose name, description or owner's name contains the query, ignoring case. The
     * query is a {@code like} pattern escaped with a backslash: escape its {@code %} and {@code _} to find them.
     */
    @Query("""
            select p from GeneratorProject p
            where p.publicProject = true and p.owner <> :owner
              and (lower(p.name) like lower(concat('%', :query, '%')) escape '\\'
                   or lower(p.description) like lower(concat('%', :query, '%')) escape '\\'
                   or lower(p.ownerName) like lower(concat('%', :query, '%')) escape '\\')
            order by lower(p.name)
            """)
    List<GeneratorProject> searchPublic(@Param("owner") String owner, @Param("query") String query, Limit limit);
}
