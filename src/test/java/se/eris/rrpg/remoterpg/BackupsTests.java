package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.BackupState;
import se.eris.rrpg.remoterpg.dto.BackupStatus;
import se.eris.rrpg.remoterpg.service.Backups;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.Statement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The database backups as the app keeps them: superadmins choose where they go and ask for one now; the backup
 * container (backup/backup.sh) writes what it did into the same row, here written as it would.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class BackupsTests {

    @Autowired
    Backups backups;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    TransactionTemplate transactions;
    @Autowired
    DataSource dataSource;

    @BeforeEach
    void freshRow() {
        containerWrites("update backup_state set destination = 'GOOGLE_DRIVE', requested_at = null, seen_at = null,"
                + " google_drive_available = null, last_started_at = null, last_finished_at = null,"
                + " last_succeeded = null, last_destination = null, last_file = null, last_size = null,"
                + " last_message = null where id = 1");
    }

    @Test
    void goToGoogleDriveUntilASuperadminChoosesOtherwise() {
        BackupStatus status = backups.status();
        assertThat(status.destination()).isEqualTo(BackupState.Destination.GOOGLE_DRIVE);
        assertThat(status.running()).isFalse();
        assertThat(status.last()).isNull();

        assertThat(backups.setDestination(BackupState.Destination.LOCAL).destination())
                .isEqualTo(BackupState.Destination.LOCAL);
        assertThat(jdbc.queryForObject("select destination from backup_state", String.class)).isEqualTo("LOCAL");
    }

    @Test
    void aBackupAskedForIsWaitingUntilTheBackupContainerStartsIt() {
        assertThat(backups.requestNow().requested()).isTrue();

        // The backup container starts it, and later tells how it went. Its clock is the database's, which in the tests
        // (a container next to this JVM) can be a moment behind this one, so it starts just after the request here.
        containerWrites("update backup_state set seen_at = now(), google_drive_available = true,"
                + " last_started_at = requested_at + interval '1 second', last_destination = 'GOOGLE_DRIVE'"
                + " where id = 1");
        BackupStatus started = backups.status();
        assertThat(started.requested()).isFalse();
        assertThat(started.running()).isTrue();
        assertThat(started.last().finishedAt()).isNull();

        containerWrites("update backup_state set last_finished_at = now(), last_succeeded = true,"
                + " last_file = 'remoterpg-2026-11-20-0400.dump', last_size = 6500 where id = 1");
        BackupStatus.Last last = backups.status().last();
        assertThat(last.succeeded()).isTrue();
        assertThat(last.file()).isEqualTo("remoterpg-2026-11-20-0400.dump");
        assertThat(last.size()).isEqualTo(6500);
        assertThat(last.destination()).isEqualTo(BackupState.Destination.GOOGLE_DRIVE);
    }

    /**
     * The backup container writes its columns of the row while the app works with it (a backup finishing as a
     * superadmin changes the destination or asks for one): the app writes only the destination and the request, so
     * what the container wrote stays, also after the app read the row before the container wrote it.
     */
    @Test
    void whatTheBackupContainerWroteStays_whenTheAppChangesTheRowItReadBefore() {
        containerWrites("update backup_state set seen_at = now(), last_started_at = now(),"
                + " last_destination = 'GOOGLE_DRIVE' where id = 1");

        transactions.executeWithoutResult(_ -> {
            assertThat(backups.status().last().finishedAt()).isNull(); // the app has read the row: started, not done
            // The backup container finishes the backup, on a connection of its own
            containerWrites("update backup_state set last_finished_at = now(), last_succeeded = true,"
                    + " last_file = 'remoterpg-2026-11-21-0400.dump', last_size = 6500 where id = 1");

            assertThat(backups.setDestination(BackupState.Destination.LOCAL).last().file())
                    .isEqualTo("remoterpg-2026-11-21-0400.dump");
            assertThat(backups.requestNow().last().succeeded()).isTrue();
        });

        BackupStatus status = backups.status();
        assertThat(status.destination()).isEqualTo(BackupState.Destination.LOCAL);
        assertThat(status.last().succeeded()).isTrue();
        assertThat(status.last().file()).isEqualTo("remoterpg-2026-11-21-0400.dump");
        assertThat(status.last().size()).isEqualTo(6500);
        assertThat(jdbc.queryForObject("select requested_at is not null from backup_state", Boolean.class)).isTrue();
    }

    /** Runs {@code sql} as the backup container does: on another connection, committed at once. */
    private void containerWrites(String sql) {
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement()) {
            connection.setAutoCommit(true);
            statement.executeUpdate(sql);
        } catch (java.sql.SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void theBackupContainerCountsAsRunningOnlyWhileItLooksIn() {
        containerWrites("update backup_state set seen_at = now() - interval '10 minutes' where id = 1");

        assertThat(backups.status().running()).isFalse();
    }

    @Test
    void theDatabaseTakesOnlyTheKnownDestinations() {
        assertThatThrownBy(() ->
                jdbc.update("update backup_state set destination = 'FTP' where id = 1"))
                .hasMessageContaining("check");
    }
}
