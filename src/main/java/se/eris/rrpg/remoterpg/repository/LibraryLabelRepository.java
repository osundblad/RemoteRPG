package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.LibraryLabel;
import se.eris.rrpg.remoterpg.dto.LibraryLabelDto;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface LibraryLabelRepository extends JpaRepository<LibraryLabel, UUID> {

    /** Whether a label has this name, ignoring case as the index that keeps the names apart does. */
    @Query("select count(l) > 0 from LibraryLabel l where lower(l.name) = lower(:name)")
    boolean isTaken(@Param("name") String name);

    /** Whether a label other than the one with this id has this name, as {@link #isTaken}. */
    @Query("select count(l) > 0 from LibraryLabel l where lower(l.name) = lower(:name) and l.id <> :id")
    boolean isTakenByAnother(@Param("name") String name, @Param("id") UUID id);

    /** Every label with how many images in the library (not in the trash, nor the samples) carry it, by name. */
    @Query("select new se.eris.rrpg.remoterpg.dto.LibraryLabelDto(l.id, l.name,"
            + " (select count(i) from LibraryImage i join i.labels x where x = l and i.trashedAt is null))"
            + " from LibraryLabel l order by lower(l.name)")
    List<LibraryLabelDto> describeAll();

    /**
     * Deletes the labels no image and no sample carries; how many went. A label on a picture in the trash is kept, so
     * the picture gets it back when it is restored.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "delete from library_label l"
            + " where not exists (select 1 from library_image_label i where i.label_id = l.id)"
            + " and not exists (select 1 from sample_picture_label s where s.label_id = l.id)", nativeQuery = true)
    int deleteUnused();

    /** A label on a sample picture (see {@link se.eris.rrpg.remoterpg.service.SamplePictures}), known by its key. */
    interface OnSample {
        String getSampleKey();

        UUID getLabelId();

        String getLabelName();
    }

    /** Every label on a sample picture, by the label's name. */
    @Query(value = "select s.sample_key as sampleKey, l.id as labelId, l.name as labelName"
            + " from sample_picture_label s join library_label l on l.id = s.label_id order by lower(l.name)",
            nativeQuery = true)
    List<OnSample> onSamples();

    /**
     * Puts the label on each of the samples that lacks it: their keys with commas between, which no key holds.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "insert into sample_picture_label (sample_key, label_id)"
            + " select k, :label from unnest(string_to_array(:keys, ',')) k on conflict do nothing", nativeQuery = true)
    void addToSamples(@Param("keys") String keys, @Param("label") UUID label);

    /** Takes these labels off the samples with these keys. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "delete from sample_picture_label where sample_key in (:keys) and label_id in (:labels)",
            nativeQuery = true)
    void removeFromSamples(@Param("keys") Collection<String> keys, @Param("labels") Collection<UUID> labels);
}
