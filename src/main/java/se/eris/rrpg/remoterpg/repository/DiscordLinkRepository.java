package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.DiscordLink;

import java.time.Instant;
import java.util.UUID;

/**
 * The campaigns' Discord channels, by campaign id. How posting went is written by updates of the webhook it was posted
 * to only: a message still on its way when the GM disconnects the channel, or connects another, changes nothing (and
 * never brings a disconnected one back, as saving the link it was sent with would).
 */
public interface DiscordLinkRepository extends JpaRepository<DiscordLink, UUID> {

    /** A message was posted to the webhook at the time. */
    @Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update DiscordLink l set l.lastPostedAt = :at"
            + " where l.sessionId = :sessionId and l.webhookId = :webhookId and l.webhookToken = :token")
    int posted(@Param("sessionId") UUID sessionId, @Param("webhookId") String webhookId,
               @Param("token") String token, @Param("at") Instant at);

    /** A message to the webhook failed at the time, for the reason. */
    @Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update DiscordLink l set l.lastFailedAt = :at, l.lastFailure = :why"
            + " where l.sessionId = :sessionId and l.webhookId = :webhookId and l.webhookToken = :token")
    int failed(@Param("sessionId") UUID sessionId, @Param("webhookId") String webhookId,
               @Param("token") String token, @Param("at") Instant at, @Param("why") String why);

    /** Discord said the webhook is gone at the time: nothing more is posted to it. */
    @Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update DiscordLink l set l.stoppedAt = :at, l.lastFailedAt = :at, l.lastFailure = :why"
            + " where l.sessionId = :sessionId and l.webhookId = :webhookId and l.webhookToken = :token"
            + " and l.stoppedAt is null")
    int stopped(@Param("sessionId") UUID sessionId, @Param("webhookId") String webhookId,
                @Param("token") String token, @Param("at") Instant at, @Param("why") String why);
}
