package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.LibraryImage;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface LibraryImageRepository extends JpaRepository<LibraryImage, UUID> {

    /** A library image's content type, without loading the picture, if it is in the library (not in the trash). */
    @Query("select i.contentType from LibraryImage i where i.id = :id and i.trashedAt is null")
    Optional<String> contentTypeOf(@Param("id") UUID id);

    /** A library image's content type, without loading the picture, whether it is in the library or in the trash. */
    @Query("select i.contentType from LibraryImage i where i.id = :id")
    Optional<String> contentTypeOfAny(@Param("id") UUID id);

    /** An image's description without its bytes. */
    record Row(UUID id, String name, String contentType, Integer width, Integer height, Instant createdAt,
               Instant trashedAt) {
    }

    /** One of an image's labels, for the images on a page. */
    record LabelOf(UUID imageId, UUID labelId, String labelName) {
    }

    /**
     * Images whose name contains {@code pattern} (lower case, with % around it; "%" for any) and that carry every one
     * of {@code labelIds} ({@code labelCount} of them; 0 for no condition), or with {@code unlabeled} only those with
     * no label, without their bytes. Those in the library, newest first; with {@code trash} those in the trash
     * instead, the last deleted first.
     */
    @Query("select new se.eris.rrpg.remoterpg.repository.LibraryImageRepository$Row("
            + "i.id, i.name, i.contentType, i.width, i.height, i.createdAt, i.trashedAt) from LibraryImage i"
            + " where lower(i.name) like :pattern escape '\\'"
            + " and ((:trash = true and i.trashedAt is not null) or (:trash = false and i.trashedAt is null))"
            + " and (:labelCount = 0 or (select count(l) from LibraryImage j join j.labels l"
            + "   where j = i and l.id in :labelIds) = :labelCount)"
            + " and (:unlabeled = false or not exists (select l from LibraryImage j join j.labels l where j = i))"
            + " order by coalesce(i.trashedAt, i.createdAt) desc, i.id")
    Slice<Row> search(@Param("pattern") String pattern, @Param("labelIds") Collection<UUID> labelIds,
                      @Param("labelCount") long labelCount, @Param("unlabeled") boolean unlabeled,
                      @Param("trash") boolean trash, Pageable page);

    @Query("select new se.eris.rrpg.remoterpg.repository.LibraryImageRepository$LabelOf(i.id, l.id, l.name)"
            + " from LibraryImage i join i.labels l where i.id in :ids order by lower(l.name)")
    List<LabelOf> labelsOf(@Param("ids") Collection<UUID> ids);

    /** One image's description without its bytes, whether it is in the library or in the trash. */
    @Query("select new se.eris.rrpg.remoterpg.repository.LibraryImageRepository$Row("
            + "i.id, i.name, i.contentType, i.width, i.height, i.createdAt, i.trashedAt) from LibraryImage i"
            + " where i.id = :id")
    Optional<Row> describe(@Param("id") UUID id);

    /** One image's bytes, read without loading the image, so a series of them is not kept in memory. */
    @Query("select i.data from LibraryImage i where i.id = :id")
    Optional<byte[]> dataOf(@Param("id") UUID id);

    /** The images with these ids that are in the library (not in the trash), with their labels. */
    @Query("select distinct i from LibraryImage i left join fetch i.labels where i.id in :ids and i.trashedAt is null")
    List<LibraryImage> findLive(@Param("ids") Collection<UUID> ids);

    /** The images with these ids that are in the trash. */
    @Query("select i from LibraryImage i where i.id in :ids and i.trashedAt is not null")
    List<LibraryImage> findTrashed(@Param("ids") Collection<UUID> ids);

    /** The ids of the images that went to the trash before {@code before}, to delete them for good. */
    @Query("select i.id from LibraryImage i where i.trashedAt < :before")
    List<UUID> trashedBefore(@Param("before") Instant before);
}
