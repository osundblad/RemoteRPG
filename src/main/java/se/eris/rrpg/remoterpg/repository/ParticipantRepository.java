package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.Participant;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ParticipantRepository extends JpaRepository<Participant, UUID> {

    List<Participant> findBySessionIdOrderByCreatedAt(UUID sessionId);

    Optional<Participant> findByIdAndSessionId(UUID id, UUID sessionId);

    Optional<Participant> findBySessionIdAndRejoinKey(UUID sessionId, String rejoinKey);
}
