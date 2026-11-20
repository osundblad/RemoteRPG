package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.BackupState;

import java.time.Instant;

/**
 * The database backups as superadmins see them: where they go, whether the backup container runs and can reach Google
 * Drive, a backup asked for and not yet started, and the last backup.
 *
 * @param running              whether the backup container has looked in within the last few minutes
 * @param googleDriveAvailable whether it has a Google Drive folder to write to; null before it has run
 * @param requested            whether a backup was asked for and has not started yet
 */
public record BackupStatus(BackupState.Destination destination, boolean running, Boolean googleDriveAvailable,
                           boolean requested, Instant seenAt, Last last) {

    /** The last backup, or null when there has been none. */
    public record Last(Instant startedAt, Instant finishedAt, Boolean succeeded, BackupState.Destination destination,
                       String file, Long size, String message) {
    }
}
