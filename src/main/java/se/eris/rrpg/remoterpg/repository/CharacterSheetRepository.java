package se.eris.rrpg.remoterpg.repository;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CharacterSheetRepository extends JpaRepository<CharacterSheet, UUID> {

    List<CharacterSheet> findBySessionId(UUID sessionId);

    /**
     * The sheet, locked until the transaction ends, to change it: a change made meanwhile (a player's hit points while
     * the GM edits the gear) waits, and then reads what the first one saved, rather than both writing from the same
     * sheet and one being lost.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from CharacterSheet s where s.characterId = :characterId")
    Optional<CharacterSheet> findForUpdate(@Param("characterId") UUID characterId);

    /**
     * Every sheet of the campaign, locked as {@link #findForUpdate} locks one, for a change to all of them (granting
     * everybody's experience, renaming a skill). Locked in the order of their ids, so two such changes, or one and a
     * change to a single sheet, never wait for each other.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from CharacterSheet s where s.sessionId = :sessionId order by s.characterId")
    List<CharacterSheet> findBySessionIdForUpdate(@Param("sessionId") UUID sessionId);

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
