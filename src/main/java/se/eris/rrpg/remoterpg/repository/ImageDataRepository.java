package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.ImageData;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** The bytes of the campaigns' pictures, each kept once a campaign (see {@link ImageData}). */
public interface ImageDataRepository extends JpaRepository<ImageData, UUID> {

    /** The campaign's bytes with this SHA-256, if it has them. */
    @Query("select d.id from ImageData d where d.sessionId = :sessionId and d.sha256 = :sha256")
    Optional<UUID> findIdBySessionIdAndSha256(@Param("sessionId") UUID sessionId, @Param("sha256") byte[] sha256);

    /** The bytes a campaign's picture shows, read without the rest of the picture. */
    @Query("select d.data from ImageData d, StoredImage i where i.id = :imageId and i.sessionId = :sessionId"
            + " and d.id = i.dataId")
    Optional<byte[]> bytesOf(@Param("imageId") UUID imageId, @Param("sessionId") UUID sessionId);

    /** The bytes a picture shows, by its id alone, for a campaign's export (which has its pictures' ids). */
    @Query("select d.data from ImageData d, StoredImage i where i.id = :imageId and d.id = i.dataId")
    Optional<byte[]> bytesOfImage(@Param("imageId") UUID imageId);

    /** The SHA-256 of the bytes a campaign's picture shows, to tell whether other bytes are the same. */
    @Query("select d.sha256 from ImageData d, StoredImage i where i.id = :imageId and i.sessionId = :sessionId"
            + " and d.id = i.dataId")
    Optional<byte[]> sha256Of(@Param("imageId") UUID imageId, @Param("sessionId") UUID sessionId);

    /**
     * The first {@code length} bytes of each of these, with how many there are in all: id, size and the bytes in each
     * row. Postgres reads no more of a stored picture than that, however large it is.
     */
    @Query(value = "select id, size, substring(data from 1 for :length) from image_data where id in (:ids)",
            nativeQuery = true)
    List<Object[]> startsOf(@Param("ids") Collection<UUID> ids, @Param("length") int length);

    /** The bytes with this id. */
    @Query("select d.data from ImageData d where d.id = :id")
    Optional<byte[]> bytesById(@Param("id") UUID id);

    /** How many bytes these are, without reading them. */
    @Query("select d.size from ImageData d where d.id = :id")
    int sizeOf(@Param("id") UUID id);

    /** The bytes the campaign's pictures take up, each of their bytes counted once. */
    @Query("select coalesce(sum(d.size), 0) from ImageData d where d.sessionId = :sessionId")
    long totalSizeBySessionId(@Param("sessionId") UUID sessionId);

    /**
     * Deletes the bytes when no picture shows them any longer, as after the last one that did was deleted (and that
     * deletion flushed). Returns how many rows went: 1 or 0.
     */
    @Modifying
    @Query("delete from ImageData d where d.id = :id"
            + " and not exists (select i.id from StoredImage i where i.dataId = d.id)")
    int deleteIfUnused(@Param("id") UUID id);

    /** Deletes the campaign's bytes in one statement, after its pictures (see {@code StoredImageRepository}). */
    @Modifying
    @Query("delete from ImageData d where d.sessionId = :sessionId")
    int deleteBySessionId(@Param("sessionId") UUID sessionId);
}
