package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import se.eris.rrpg.remoterpg.domain.LibraryLabel;
import se.eris.rrpg.remoterpg.dto.LibraryLabelDto;

import java.util.List;
import java.util.UUID;

public interface LibraryLabelRepository extends JpaRepository<LibraryLabel, UUID> {

    boolean existsByNameIgnoreCase(String name);

    boolean existsByNameIgnoreCaseAndIdNot(String name, UUID id);

    /** Every label with how many images in the library (not in the trash) carry it, by name. */
    @Query("select new se.eris.rrpg.remoterpg.dto.LibraryLabelDto(l.id, l.name,"
            + " (select count(i) from LibraryImage i join i.labels x where x = l and i.trashedAt is null))"
            + " from LibraryLabel l order by lower(l.name)")
    List<LibraryLabelDto> describeAll();

    /**
     * Deletes the labels no image carries; how many went. A label on a picture in the trash is kept, so the picture
     * gets it back when it is restored.
     */
    @Modifying(clearAutomatically = true)
    @Query("delete from LibraryLabel l where not exists"
            + " (select i from LibraryImage i join i.labels x where x = l)")
    int deleteUnused();
}
