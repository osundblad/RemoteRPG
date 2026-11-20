package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.Lock;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.GameSession;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface GameSessionRepository extends JpaRepository<GameSession, UUID> {

    Optional<GameSession> findByJoinCode(String joinCode);

    /**
     * The campaign, locked until the transaction ends, to change its rules: they are kept as one value, so two changes
     * made at the same time (the GM's settings and a co-GM's stats) would otherwise each write back the rules as they
     * read them, and one would be lost. The second waits, and then reads what the first saved.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from GameSession s where s.id = :id")
    Optional<GameSession> findForUpdate(@Param("id") UUID id);

    boolean existsByJoinCode(String joinCode);

    List<GameSession> findAllByOrderByCreatedAtDesc();

    /** Gives every campaign without an owner to the user; returns how many. */
    @Modifying
    @Query("update GameSession s set s.ownerUserId = :userId where s.ownerUserId is null")
    int assignOwnerless(@Param("userId") UUID userId);

    /** The campaigns whose rules (JSON) contain the text, e.g. a tables project's id; the caller checks where. */
    @Query(value = "SELECT * FROM game_session WHERE rules LIKE '%' || :text || '%'", nativeQuery = true)
    List<GameSession> findByRulesContaining(@Param("text") String text);
}
