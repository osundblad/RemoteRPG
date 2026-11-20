package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.Participant;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ParticipantRepository extends JpaRepository<Participant, UUID> {

    long countBySessionId(UUID sessionId);


    List<Participant> findBySessionIdOrderByCreatedAt(UUID sessionId);

    Optional<Participant> findByIdAndSessionId(UUID id, UUID sessionId);

    Optional<Participant> findBySessionIdAndRejoinKeyHash(UUID sessionId, String rejoinKeyHash);

    /** The user's participant in the campaign, if they are in it. */
    Optional<Participant> findBySessionIdAndUserId(UUID sessionId, UUID userId);

    /** Every campaign membership of the user, the newest first. */
    List<Participant> findByUserIdOrderByCreatedAtDesc(UUID userId);
}
