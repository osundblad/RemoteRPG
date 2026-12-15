package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CalendarFeed;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

/** The personal calendar feeds, found by the token in their address or by whose they are. */
public interface CalendarFeedRepository extends JpaRepository<CalendarFeed, UUID> {

    Optional<CalendarFeed> findByToken(String token);

    /** The signed-in user's feed in use. */
    Optional<CalendarFeed> findByUserIdAndReplacedAtIsNull(UUID userId);

    /** The guest's feed in use. */
    Optional<CalendarFeed> findByParticipantIdAndReplacedAtIsNull(UUID participantId);
    /** How many of the user's feeds were made after the time. */
    long countByUserIdAndCreatedAtAfter(UUID userId, Instant after);
    /** How many of the place's feeds were made after the time. */
    long countByParticipantIdAndCreatedAtAfter(UUID participantId, Instant after);
    /** Removes the feeds replaced before the time; returns how many. */
    @Transactional
    @Modifying
    @Query("delete from CalendarFeed f where f.replacedAt < :before")
    int deleteReplacedBefore(@Param("before") Instant before);

    /** Google's calendar fetched the feed at the time (kept when it did so within the minute before). */
    @Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update CalendarFeed f set f.googleFetchedAt = :at"
            + " where f.id = :id and (f.googleFetchedAt is null or f.googleFetchedAt < :before)")
    int fetchedByGoogle(@Param("id") UUID id, @Param("at") Instant at, @Param("before") Instant before);

    /** Another calendar fetched the feed at the time (kept when one did so within the minute before). */
    @Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update CalendarFeed f set f.otherFetchedAt = :at"
            + " where f.id = :id and (f.otherFetchedAt is null or f.otherFetchedAt < :before)")
    int fetchedByOther(@Param("id") UUID id, @Param("at") Instant at, @Param("before") Instant before);
}
