package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.repository.query.Param;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.jpa.repository.Lock;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.Token;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TokenRepository extends JpaRepository<Token, UUID> {

    List<Token> findByMapIdOrderByCreatedAt(UUID mapId);

    /**
     * A token, locked until the transaction ends, to change its states: they are written back as a whole, so changes
     * made at the same time would otherwise undo each other. The second waits, and then reads what the first saved.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from Token t where t.id = :id and t.mapId = :mapId")
    Optional<Token> findForUpdate(@Param("id") UUID id, @Param("mapId") UUID mapId);

    /**
     * Every token of the map, locked as {@link #findForUpdate} locks one, for a change to all of them (a new turn).
     * Locked in the order of their ids, as every lock on several is taken, so two of them never wait for each other.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from Token t where t.mapId = :mapId order by t.id")
    List<Token> findByMapIdForUpdate(@Param("mapId") UUID mapId);

    /** Every token of the campaign, locked as {@link #findByMapIdForUpdate} locks those of a map. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from Token t where t.sessionId = :sessionId order by t.id")
    List<Token> findBySessionIdForUpdate(@Param("sessionId") UUID sessionId);

    Optional<Token> findByIdAndMapId(UUID id, UUID mapId);

    long countByMapId(UUID mapId);

    long countByMapIdAndOwnerParticipantId(UUID mapId, UUID ownerParticipantId);

    List<Token> findByOwnerParticipantId(UUID ownerParticipantId);

    List<Token> findByCharacterId(UUID characterId);

    List<Token> findBySessionId(UUID sessionId);
}
