package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.BackupState;
import se.eris.rrpg.remoterpg.dto.BackupStatus;
import se.eris.rrpg.remoterpg.repository.BackupStateRepository;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/**
 * The database backups, which the backup container makes (backup/backup.sh, see docs/production.md "Backups"):
 * superadmins choose where they go and may ask for one now, and see how the last one went. For a caller who has checked
 * that the actor is a superadmin. Only the destination and the request are written, and only they (see
 * {@link BackupStateRepository}).
 */
@Service
@Transactional
public class Backups {

    /** The backup container looks in every half minute; longer than this without it means it is not running. */
    static final Duration RUNNING_WITHIN = Duration.ofMinutes(3);

    private final BackupStateRepository states;
    private final Clock clock;

    @Autowired
    public Backups(BackupStateRepository states) {
        this(states, Clock.systemUTC());
    }

    Backups(BackupStateRepository states, Clock clock) {
        this.states = states;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public BackupStatus status() {
        return status(state());
    }

    /** Sends the backups from now on to the destination. */
    public BackupStatus setDestination(BackupState.Destination destination) {
        if (destination == null) {
            throw Errors.badRequest("Choose where the backups go");
        }
        states.setDestination(destination.name());
        return status(state());
    }

    /** Asks the backup container for a backup now; it starts within half a minute when it runs. */
    public BackupStatus requestNow() {
        states.setRequestedAt(clock.instant());
        return status(state());
    }

    private @NonNull BackupState state() {
        return states.findById(BackupState.ID).orElseThrow(() -> new IllegalStateException("No backup_state row"));
    }

    private @NonNull BackupStatus status(BackupState state) {
        Instant now = clock.instant();
        boolean running = state.getSeenAt() != null && state.getSeenAt().isAfter(now.minus(RUNNING_WITHIN));
        boolean requested = state.getRequestedAt() != null
                && (state.getLastStartedAt() == null || state.getRequestedAt().isAfter(state.getLastStartedAt()));
        BackupStatus.Last last = state.getLastStartedAt() == null ? null
                : new BackupStatus.Last(state.getLastStartedAt(), state.getLastFinishedAt(), state.getLastSucceeded(),
                state.getLastDestination(), state.getLastFile(), state.getLastSize(), state.getLastMessage());
        return new BackupStatus(state.getDestination(), running, state.getGoogleDriveAvailable(), requested,
                state.getSeenAt(), last);
    }
}
