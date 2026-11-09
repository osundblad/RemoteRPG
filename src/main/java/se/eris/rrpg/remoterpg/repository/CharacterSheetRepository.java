package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;

import java.util.List;
import java.util.UUID;

public interface CharacterSheetRepository extends JpaRepository<CharacterSheet, UUID> {

    List<CharacterSheet> findBySessionId(UUID sessionId);

    /** Deletes the sheets of characters that no longer have a token on any map. */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "DELETE FROM character_sheet cs WHERE cs.session_id = :sessionId"
            + " AND NOT EXISTS (SELECT 1 FROM token t WHERE t.character_id = cs.character_id)", nativeQuery = true)
    int deleteOrphans(@Param("sessionId") UUID sessionId);

    /** How many sheets have a value for each of the campaign's stats: [statId, count]. */
    @Query(value = "SELECT cs.stat_id, COUNT(*) FROM character_stat cs JOIN character_sheet s"
            + " ON s.character_id = cs.character_id WHERE s.session_id = :sessionId GROUP BY cs.stat_id",
            nativeQuery = true)
    List<Object[]> countStatValues(@Param("sessionId") UUID sessionId);
}
