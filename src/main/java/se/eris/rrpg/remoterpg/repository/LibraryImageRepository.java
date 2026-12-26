package se.eris.rrpg.remoterpg.repository;

import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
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

    /** An image's description, without its bytes, as a query selects it from {@code LibraryImage i}. */
    String ROW = "select new se.eris.rrpg.remoterpg.repository.LibraryImageRepository$Row("
            + "i.id, i.name, i.contentType, i.width, i.height, i.createdAt, i.trashedAt) from LibraryImage i";

    /** The conditions of a search: the name, the labels, or no label (see {@link #search}). */
    String MATCHING = " where lower(i.name) like :pattern escape '\\'"
            + " and (:labelCount = 0 or (select count(l) from LibraryImage j join j.labels l"
            + "   where j = i and l.id in :labelIds) = :labelCount)"
            + " and (:unlabeled = false or not exists (select l from LibraryImage j join j.labels l where j = i))";

    /**
     * Images in the library (not in the trash) whose name contains {@code pattern} (lower case, with % around it; "%"
     * for any) and that carry every one of {@code labelIds} ({@code labelCount} of them; 0 for no condition), or with
     * {@code unlabeled} only those with no label, without their bytes, newest first.
     */
    @Query(ROW + MATCHING + " and i.trashedAt is null order by i.createdAt desc, i.id")
    Slice<Row> search(@Param("pattern") String pattern, @Param("labelIds") Collection<UUID> labelIds,
                      @Param("labelCount") long labelCount, @Param("unlabeled") boolean unlabeled, Pageable page);

    /** As {@link #search}, the images in the trash instead, the last deleted first. */
    @Query(ROW + MATCHING + " and i.trashedAt is not null order by i.trashedAt desc, i.id")
    Slice<Row> searchTrash(@Param("pattern") String pattern, @Param("labelIds") Collection<UUID> labelIds,
                           @Param("labelCount") long labelCount, @Param("unlabeled") boolean unlabeled,
                           Pageable page);

    @Query("select new se.eris.rrpg.remoterpg.repository.LibraryImageRepository$LabelOf(i.id, l.id, l.name)"
            + " from LibraryImage i join i.labels l where i.id in :ids order by lower(l.name)")
    List<LabelOf> labelsOf(@Param("ids") Collection<UUID> ids);

    /** The descriptions of the images with these ids, without their bytes, in the library or in the trash. */
    @Query(ROW + " where i.id in :ids")
    List<Row> describeAll(@Param("ids") Collection<UUID> ids);

    /** What a download needs of an image: its name, type, whether it is in the trash, and its size in bytes. */
    interface Sized {
        UUID getId();

        String getName();

        String getContentType();

        boolean isTrashed();

        long getSize();
    }

    /**
     * {@link Sized} for the images with these ids, in the library or in the trash, without loading their bytes (in
     * SQL: the query language's octet_length takes only text).
     */
    @Query(value = "select id, name, content_type as contentType, trashed_at is not null as trashed,"
            + " octet_length(data) as size from library_image where id in (:ids)", nativeQuery = true)
    List<Sized> sizes(@Param("ids") Collection<UUID> ids);

    /**
     * One image's bytes, read without loading the image, so a series of them is not kept in memory; one in the trash
     * only with {@code trashToo}. The array itself, as {@link ImageDataRepository} says.
     */
    @Query("select i.data from LibraryImage i where i.id = :id and (:trashToo = true or i.trashedAt is null)")
    byte @Nullable [] findDataOf(@Param("id") UUID id, @Param("trashToo") boolean trashToo);

    /** As {@link #findDataOf}, empty when there is no such image. */
    default Optional<byte[]> dataOf(UUID id, boolean trashToo) {
        return Optional.ofNullable(findDataOf(id, trashToo));
    }

    /** How many bytes an image is, in the library or in the trash, without reading them (in SQL, as {@link #sizes}). */
    @Query(value = "select octet_length(data) from library_image where id = :id", nativeQuery = true)
    Optional<Integer> sizeOf(@Param("id") UUID id);

    /** At most {@code length} of an image's bytes, as {@link ImageDataRepository#findPieceOf} reads a campaign's. */
    @Query(value = "select substring(data from :start for :length) from library_image where id = :id",
            nativeQuery = true)
    byte @Nullable [] findPieceOf(@Param("id") UUID id, @Param("start") int start, @Param("length") int length);

    /** The pictures in the library (not in the trash) with this SHA-256, the first added first. */
    @Query("select i.id from LibraryImage i where i.sha256 = :sha256 and i.trashedAt is null"
            + " order by i.createdAt, i.id")
    List<UUID> idsWith(@Param("sha256") byte[] sha256);

    /** A picture's id and its size in bytes. */
    interface IdAndSize {
        UUID getId();

        long getSize();
    }

    /** Every picture in the library (not in the trash) with its size, its bytes not read, the first added first. */
    @Query(value = "select id, octet_length(data) as size from library_image where trashed_at is null"
            + " order by created_at, id", nativeQuery = true)
    List<IdAndSize> allSizes();

    /** How many of the images with these ids are in the library (not in the trash). */
    @Query("select count(i) from LibraryImage i where i.id in :ids and i.trashedAt is null")
    long countLive(@Param("ids") Collection<UUID> ids);

    /**
     * Names the image if it is in the library (not in the trash): only its name is written, as whoever uploaded it may
     * be deleted at the same moment, and its bytes are not loaded. How many were named.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update LibraryImage i set i.name = :name where i.id = :id and i.trashedAt is null")
    int rename(@Param("id") UUID id, @Param("name") String name);

    /**
     * Moves the images with these ids that are in the library to the trash, without loading them (or their bytes);
     * how many moved.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update LibraryImage i set i.trashedAt = :now where i.id in :ids and i.trashedAt is null")
    int trash(@Param("ids") Collection<UUID> ids, @Param("now") Instant now);

    /** Puts the images with these ids that are in the trash back in the library; how many came back. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update LibraryImage i set i.trashedAt = null where i.id in :ids and i.trashedAt is not null")
    int restore(@Param("ids") Collection<UUID> ids);

    /**
     * Deletes the images with these ids that are in the trash (the database takes their labels and campaigns' links
     * to them with them); how many went.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from LibraryImage i where i.id in :ids and i.trashedAt is not null")
    int deleteTrashed(@Param("ids") Collection<UUID> ids);

    /** Has this transaction's statements fail when they wait for longer than two seconds for a row another has. */
    @Query(value = "select set_config('lock_timeout', '2s', true)", nativeQuery = true)
    String waitShortly();

    /** Deletes, in one statement, the images that went to the trash before {@code before}; how many went. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from LibraryImage i where i.trashedAt < :before")
    int deleteTrashedBefore(@Param("before") Instant before);

    /** Puts the label on every image with these ids that lacks it, without loading the images. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "insert into library_image_label (image_id, label_id) select i.id, :label from library_image i"
            + " where i.id in (:ids) on conflict do nothing", nativeQuery = true)
    void addLabel(@Param("ids") Collection<UUID> ids, @Param("label") UUID label);

    /** Takes these labels off the images with these ids, without loading the images. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "delete from library_image_label where image_id in (:ids) and label_id in (:labels)",
            nativeQuery = true)
    void removeLabels(@Param("ids") Collection<UUID> ids, @Param("labels") Collection<UUID> labels);
}
