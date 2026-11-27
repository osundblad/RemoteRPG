package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.ImageDto;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

public interface StoredImageRepository extends JpaRepository<StoredImage, UUID> {

    Optional<StoredImage> findByIdAndSessionId(UUID id, UUID sessionId);

    /** The content type of a campaign's image, without loading the picture. */
    @Query("select i.contentType from StoredImage i where i.id = :id and i.sessionId = :sessionId")
    Optional<String> contentTypeOf(@Param("id") UUID id, @Param("sessionId") UUID sessionId);

    @SuppressWarnings("BooleanMethodIsAlwaysInverted")
    boolean existsByIdAndSessionId(UUID id, UUID sessionId);

    /** Whether the campaign has that picture, for floors. */
    boolean existsByIdAndSessionIdAndFloorTrue(UUID id, UUID sessionId);

    /** The campaign's picture of one of the app's own floor textures, if it has been made. */
    @Query("select i.id from StoredImage i where i.sessionId = :sessionId and i.builtin = :builtin")
    Optional<UUID> findIdOfBuiltin(@Param("sessionId") UUID sessionId, @Param("builtin") String builtin);

    /** The campaign's images newest first, without loading the bytes (a library may hold a gigabyte of them). */
    @Query("select new se.eris.rrpg.remoterpg.dto.ImageDto(i.id, i.name, i.folder, i.type, i.floor, i.contentType, i.createdAt, i.builtin)"
            + " from StoredImage i where i.sessionId = :sessionId order by i.createdAt desc")
    List<ImageDto> describeNewestFirstBySessionId(@Param("sessionId") UUID sessionId);

    /** See {@link #describeBySessionIdAndType}. */
    @Query("select new se.eris.rrpg.remoterpg.dto.ImageDto(i.id, i.name, i.folder, i.type, i.floor, i.contentType, i.createdAt, i.builtin)"
            + " from StoredImage i where i.sessionId = :sessionId and i.type = :stored and i.floor = :floor order by i.createdAt desc")
    List<ImageDto> describeBySessionIdAndStored(@Param("sessionId") UUID sessionId, @Param("stored") ImageType stored,
                                                @Param("floor") boolean floor);

    /** The campaign's images of one type newest first, without loading the bytes. */
    default List<ImageDto> describeBySessionIdAndType(UUID sessionId, ImageType type) {
        return describeBySessionIdAndStored(sessionId, StoredImage.storedAs(type), type == ImageType.FLOOR);
    }

    /** Like {@link #describeNewestFirstBySessionId}, oldest first (for an export, in the order they were added). */
    @Query("select new se.eris.rrpg.remoterpg.dto.ImageDto(i.id, i.name, i.folder, i.type, i.floor, i.contentType, i.createdAt, i.builtin)"
            + " from StoredImage i where i.sessionId = :sessionId order by i.createdAt")
    List<ImageDto> describeBySessionId(@Param("sessionId") UUID sessionId);


    /** [campaign id, how many images] for every campaign that has any. */
    @Query("select i.sessionId, count(i) from StoredImage i group by i.sessionId")
    List<Object[]> countPerSession();

    /** How many images each campaign has, in one query; a campaign without any is not there. */
    default Map<UUID, Long> countBySession() {
        Map<UUID, Long> counts = new HashMap<>();
        for (Object[] row : countPerSession()) {
            counts.put((UUID) row[0], (Long) row[1]);
        }
        return counts;
    }

    /** The campaign's copy of a library image for this use, if it has one. */
    default Optional<StoredImage> findFirstBySessionIdAndLibraryImageIdAndType(UUID sessionId, UUID libraryImageId,
                                                                              ImageType type) {
        return findFirstBySessionIdAndLibraryImageIdAndTypeAndFloor(sessionId, libraryImageId,
                StoredImage.storedAs(type), type == ImageType.FLOOR);
    }

    Optional<StoredImage> findFirstBySessionIdAndLibraryImageIdAndTypeAndFloor(UUID sessionId, UUID libraryImageId,
                                                                              ImageType stored, boolean floor);

    /** The bytes the campaign's images take up. Reads the stored lengths, not the images. */
    @Query(value = "SELECT COALESCE(SUM(octet_length(data)), 0) FROM image WHERE session_id = :sessionId",
            nativeQuery = true)
    long totalBytesBySessionId(@Param("sessionId") UUID sessionId);

    /**
     * Deletes the campaign's images in one statement: a derived delete would load every image, bytes and all, to remove
     * them one by one.
     */
    @Modifying
    @Query("delete from StoredImage i where i.sessionId = :sessionId")
    int deleteBySessionId(@Param("sessionId") UUID sessionId);
}
