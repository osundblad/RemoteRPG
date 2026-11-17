package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.ImageDto;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface StoredImageRepository extends JpaRepository<StoredImage, UUID> {

    Optional<StoredImage> findByIdAndSessionId(UUID id, UUID sessionId);

    @SuppressWarnings("BooleanMethodIsAlwaysInverted")
    boolean existsByIdAndSessionId(UUID id, UUID sessionId);

    List<StoredImage> findBySessionIdOrderByCreatedAtDesc(UUID sessionId);

    /** Like {@link #findBySessionIdOrderByCreatedAtDesc} but without loading the bytes, oldest first. */
    @Query("select new se.eris.rrpg.remoterpg.dto.ImageDto(i.id, i.name, i.folder, i.type, i.contentType, i.createdAt)"
            + " from StoredImage i where i.sessionId = :sessionId order by i.createdAt")
    List<ImageDto> describeBySessionId(@Param("sessionId") UUID sessionId);

    List<StoredImage> findBySessionIdAndTypeOrderByCreatedAtDesc(UUID sessionId, ImageType type);

    long countBySessionId(UUID sessionId);

    /** The bytes the campaign's images take up. Reads the stored lengths, not the images. */
    @Query(value = "SELECT COALESCE(SUM(octet_length(data)), 0) FROM image WHERE session_id = :sessionId",
            nativeQuery = true)
    long totalBytesBySessionId(@Param("sessionId") UUID sessionId);

    void deleteBySessionId(UUID sessionId);
}
