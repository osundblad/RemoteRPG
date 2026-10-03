package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.Token;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TokenRepository extends JpaRepository<Token, UUID> {

    List<Token> findBySessionIdOrderByCreatedAt(UUID sessionId);

    Optional<Token> findByIdAndSessionId(UUID id, UUID sessionId);

    long countBySessionId(UUID sessionId);

    long countBySessionIdAndOwnerParticipantId(UUID sessionId, UUID ownerParticipantId);
}
