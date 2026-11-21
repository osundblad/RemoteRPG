package se.eris.rrpg.remoterpg.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import se.eris.rrpg.remoterpg.domain.BackupState;

import java.time.Instant;

/**
 * The backups' one row. The app changes only the destination and the request, each with an update of that column
 * alone: the other columns are the backup container's (backup/backup.sh), which it may be writing at the same moment.
 * Each update forgets what was read before it, so the row is read afresh after.
 */
public interface BackupStateRepository extends JpaRepository<BackupState, Integer> {

    /** Sends the backups to {@code destination} (a {@link BackupState.Destination} name) from now on. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "update backup_state set destination = :destination where id = 1", nativeQuery = true)
    int setDestination(@Param("destination") String destination);

    /** Asks for a backup now, as at {@code at}. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "update backup_state set requested_at = :at where id = 1", nativeQuery = true)
    int setRequestedAt(@Param("at") Instant at);
}
