package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;

import java.util.List;
import java.util.UUID;

public interface GeneratorProjectRepository extends JpaRepository<GeneratorProject, UUID> {

    List<GeneratorProject> findByOwnerEmailOrderByNameAsc(String ownerEmail);

    boolean existsByOwnerEmailAndNameIgnoreCase(String ownerEmail, String name);

    /** Public projects of other owners whose name or description contains the query, ignoring case. */
    @Query("""
            select p from GeneratorProject p
            where p.publicProject = true and p.ownerEmail <> :owner
              and (lower(p.name) like lower(concat('%', :query, '%'))
                   or lower(p.description) like lower(concat('%', :query, '%'))
                   or lower(p.ownerName) like lower(concat('%', :query, '%')))
            order by lower(p.name)
            """)
    List<GeneratorProject> searchPublic(@Param("owner") String owner, @Param("query") String query, Limit limit);
}
