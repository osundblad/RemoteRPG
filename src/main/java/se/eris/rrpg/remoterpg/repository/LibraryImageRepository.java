package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.LibraryImage;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface LibraryImageRepository extends JpaRepository<LibraryImage, UUID> {

    /** A library image's content type, without loading the picture. */
    @Query("select i.contentType from LibraryImage i where i.id = :id")
    Optional<String> contentTypeOf(@Param("id") UUID id);

    /** An image's description without its bytes. */
    record Row(UUID id, String name, String contentType, Integer width, Integer height, java.time.Instant createdAt) {
    }

    /** One of an image's labels, for the images on a page. */
    record LabelOf(UUID imageId, UUID labelId, String labelName) {
    }

    /**
     * Images whose name contains {@code pattern} (lower case, with % around it; "%" for any) and that carry every one
     * of {@code labelIds} ({@code labelCount} of them; 0 for no condition), newest first, without their bytes.
     */
    @Query("select new se.eris.rrpg.remoterpg.repository.LibraryImageRepository$Row("
            + "i.id, i.name, i.contentType, i.width, i.height, i.createdAt) from LibraryImage i"
            + " where lower(i.name) like :pattern escape '\\'"
            + " and (:labelCount = 0 or (select count(l) from LibraryImage j join j.labels l"
            + "   where j = i and l.id in :labelIds) = :labelCount)"
            + " order by i.createdAt desc, i.id")
    Slice<Row> search(@Param("pattern") String pattern, @Param("labelIds") Collection<UUID> labelIds,
                      @Param("labelCount") long labelCount, Pageable page);

    @Query("select new se.eris.rrpg.remoterpg.repository.LibraryImageRepository$LabelOf(i.id, l.id, l.name)"
            + " from LibraryImage i join i.labels l where i.id in :ids order by lower(l.name)")
    List<LabelOf> labelsOf(@Param("ids") Collection<UUID> ids);
}
