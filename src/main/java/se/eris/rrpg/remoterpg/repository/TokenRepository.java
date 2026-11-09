package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.Token;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TokenRepository extends JpaRepository<Token, UUID> {

    List<Token> findByMapIdOrderByCreatedAt(UUID mapId);

    Optional<Token> findByIdAndMapId(UUID id, UUID mapId);

    long countByMapId(UUID mapId);

    long countByMapIdAndOwnerParticipantId(UUID mapId, UUID ownerParticipantId);

    List<Token> findByOwnerParticipantId(UUID ownerParticipantId);

    List<Token> findByCharacterId(UUID characterId);

    List<Token> findBySessionId(UUID sessionId);
}
