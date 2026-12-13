package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.PlannedSession;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

/**
 * The campaigns' planned sessions. Their reminders are marked as posted by an update that only one caller can make
 * ({@link #markDayReminded}, {@link #markHoursReminded}), so a reminder is never posted twice.
 */
public interface PlannedSessionRepository extends JpaRepository<PlannedSession, UUID> {

    /** The campaigns' sessions that start after the time, the earliest first. */
    List<PlannedSession> findBySessionIdInAndStartsAtAfterOrderByStartsAt(Collection<UUID> sessionIds, Instant after);

    /** The campaign's sessions not cancelled that start in the time span, for its past sessions. */
    List<PlannedSession> findBySessionIdAndCancelledAtIsNullAndStartsAtBetween(UUID sessionId, Instant from,
                                                                               Instant to);

    /** Those not cancelled that start in the time span, for their reminders. */
    List<PlannedSession> findByCancelledAtIsNullAndStartsAtBetween(Instant from, Instant to);

    /**
     * The player can't make the session: whether that was news. Its own row, so players saying so at the same time
     * never undo each other.
     */
    @Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "insert into planned_session_absent (planned_session_id, participant_id) values (:id, :participant)"
            + " on conflict do nothing", nativeQuery = true)
    int addAbsent(@Param("id") UUID id, @Param("participant") UUID participant);

    /** The player can make the session after all: whether they had said they couldn't. */
    @Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "delete from planned_session_absent where planned_session_id = :id and participant_id = :participant",
            nativeQuery = true)
    int removeAbsent(@Param("id") UUID id, @Param("participant") UUID participant);

    /** Marks the reminder of the day before as done, when nobody has yet: whether this call did. */
    @Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update PlannedSession s set s.dayRemindedAt = :at"
            + " where s.id = :id and s.dayRemindedAt is null and s.startsAt = :startsAt")
    int markDayReminded(@Param("id") UUID id, @Param("startsAt") Instant startsAt, @Param("at") Instant at);

    /** Marks the reminder two hours before as done, when nobody has yet: whether this call did. */
    @Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update PlannedSession s set s.hoursRemindedAt = :at"
            + " where s.id = :id and s.hoursRemindedAt is null and s.startsAt = :startsAt")
    int markHoursReminded(@Param("id") UUID id, @Param("startsAt") Instant startsAt, @Param("at") Instant at);
}
