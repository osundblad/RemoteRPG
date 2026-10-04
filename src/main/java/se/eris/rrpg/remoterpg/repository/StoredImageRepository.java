package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface StoredImageRepository extends JpaRepository<StoredImage, UUID> {

    Optional<StoredImage> findByIdAndSessionId(UUID id, UUID sessionId);

    boolean existsByIdAndSessionId(UUID id, UUID sessionId);

    List<StoredImage> findBySessionIdOrderByCreatedAtDesc(UUID sessionId);

    List<StoredImage> findBySessionIdAndTypeOrderByCreatedAtDesc(UUID sessionId, ImageType type);

    long countBySessionId(UUID sessionId);

    long deleteBySessionId(UUID sessionId);
}
