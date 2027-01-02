package se.eris.rrpg.remoterpg.repository;

import org.jspecify.annotations.Nullable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.ImageData;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * The bytes of the campaigns' pictures, each kept once a campaign (see {@link ImageData}).
 * <p>
 * A query for bytes returns the array itself, null for none, and a method beside it makes that an {@link Optional}:
 * asked for an {@code Optional<byte[]>}, Spring Data converts the array to one of the Optional's type, a byte at a
 * time, which took some 200 ms for each megabyte.
 */
public interface ImageDataRepository extends JpaRepository<ImageData, UUID> {

    /** The campaign's bytes with this SHA-256, if it has them. */
    @Query("select d.id from ImageData d where d.sessionId = :sessionId and d.sha256 = :sha256")
    Optional<UUID> findIdBySessionIdAndSha256(@Param("sessionId") UUID sessionId, @Param("sha256") byte[] sha256);

    /** The bytes a campaign's picture shows, read without the rest of the picture. */
    @Query("select d.data from ImageData d, StoredImage i where i.id = :imageId and i.sessionId = :sessionId"
            + " and d.id = i.dataId")
    byte @Nullable [] findBytesOf(@Param("imageId") UUID imageId, @Param("sessionId") UUID sessionId);

    /** As {@link #findBytesOf}, empty when the campaign has no such picture. */
    default Optional<byte[]> bytesOf(UUID imageId, UUID sessionId) {
        return Optional.ofNullable(findBytesOf(imageId, sessionId));
    }

    /** Where the bytes a campaign's picture shows are, and how many, without reading them. */
    interface Stored {
        UUID getId();

        int getSize();
    }

    /** {@link Stored} for a campaign's picture, if it has it. */
    @Query("select d.id as id, d.size as size from ImageData d, StoredImage i"
            + " where i.id = :imageId and i.sessionId = :sessionId and d.id = i.dataId")
    Optional<Stored> storedOf(@Param("imageId") UUID imageId, @Param("sessionId") UUID sessionId);

    /**
     * At most {@code length} of these bytes, from number {@code start} (the first is 1); null when they are gone.
     * Postgres reads no more of them than that, as they are stored uncompressed (the column's storage is EXTERNAL).
     */
    @Query(value = "select substring(data from :start for :length) from image_data where id = :id",
            nativeQuery = true)
    byte @Nullable [] findPieceOf(@Param("id") UUID id, @Param("start") int start, @Param("length") int length);

    /** The bytes a picture shows, by its id alone, for a campaign's export (which has its pictures' ids). */
    @Query("select d.data from ImageData d, StoredImage i where i.id = :imageId and d.id = i.dataId")
    byte @Nullable [] findBytesOfImage(@Param("imageId") UUID imageId);

    /** As {@link #findBytesOfImage}, empty when there is no such picture. */
    default Optional<byte[]> bytesOfImage(UUID imageId) {
        return Optional.ofNullable(findBytesOfImage(imageId));
    }

    /** The SHA-256 of the bytes a campaign's picture shows, to tell whether other bytes are the same. */
    @Query("select d.sha256 from ImageData d, StoredImage i where i.id = :imageId and i.sessionId = :sessionId"
            + " and d.id = i.dataId")
    byte @Nullable [] findSha256Of(@Param("imageId") UUID imageId, @Param("sessionId") UUID sessionId);

    /** As {@link #findSha256Of}, empty when the campaign has no such picture. */
    default Optional<byte[]> sha256Of(UUID imageId, UUID sessionId) {
        return Optional.ofNullable(findSha256Of(imageId, sessionId));
    }

    /**
     * The first {@code length} bytes of each of these, with how many there are in all: id, size and the bytes in each
     * row. Postgres reads no more of a stored picture than that, however large it is.
     */
    @Query(value = "select id, size, substring(data from 1 for :length) from image_data where id in (:ids)",
            nativeQuery = true)
    List<Object[]> startsOf(@Param("ids") Collection<UUID> ids, @Param("length") int length);

    /** The bytes with this id. */
    @Query("select d.data from ImageData d where d.id = :id")
    byte @Nullable [] findBytesById(@Param("id") UUID id);

    /** As {@link #findBytesById}, empty when there are none. */
    default Optional<byte[]> bytesById(UUID id) {
        return Optional.ofNullable(findBytesById(id));
    }

    /** How many bytes these are, without reading them. */
    @Query("select d.size from ImageData d where d.id = :id")
    int sizeOf(@Param("id") UUID id);

    /** The bytes the campaign's pictures take up, each of their bytes counted once. */
    @Query("select coalesce(sum(d.size), 0) from ImageData d where d.sessionId = :sessionId")
    long totalSizeBySessionId(@Param("sessionId") UUID sessionId);

    /** How many bytes the campaign's pictures are, each counted whole though others show the same bytes. */
    @Query("select coalesce(sum(d.size), 0) from ImageData d, StoredImage i"
            + " where i.sessionId = :sessionId and d.id = i.dataId")
    long sizeOfEachPicture(@Param("sessionId") UUID sessionId);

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
