package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/**
 * The database backups' one row: where superadmins chose to keep them, a request for one now, and what the backup
 * container (backup/backup.sh) last did, which it writes itself. The app only changes {@link #destination} and
 * {@link #requestedAt}.
 */
@Entity
@Table(name = "backup_state")
@Getter
@Setter
@NoArgsConstructor
public class BackupState {

    /** The only row. */
    public static final int ID = 1;

    /** Where the backups go. */
    public enum Destination {
        /** The Google Drive folder that syncs from the computer, so a backup leaves it. */
        GOOGLE_DRIVE,
        /** A folder on the computer only. */
        LOCAL
    }

    @Id
    private int id;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Destination destination;

    /** When a superadmin last asked for a backup now; the backup container makes one if it has not since. */
    private Instant requestedAt;

    /** Whether the backup container has a Google Drive folder to write to; null until it has run. */
    private Boolean googleDriveAvailable;

    /** When the backup container last looked in; it does every half minute while it runs. */
    private Instant seenAt;

    private Instant lastStartedAt;
    private Instant lastFinishedAt;
    private Boolean lastSucceeded;

    @Enumerated(EnumType.STRING)
    private Destination lastDestination;

    private String lastFile;
    private Long lastSize;
    /** Why the last backup failed, or a note about it. */
    private String lastMessage;
}
