package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/**
 * A session of a campaign that its GMs planned: when it starts and how long it lasts, in the time zone it was planned
 * in, with a note for the players. Kept when it moves (with the start it had) or is canceled (marked so) until its
 * start has passed, so everybody sees what changed, and for a while after it has ended, for the calendars that show
 * it. Gone with its campaign. (Its {@code sessionId} is the campaign's, as everywhere.)
 */
@Entity
@Table(name = "planned_session")
@Getter
@Setter
@NoArgsConstructor
public class PlannedSession {

    @Id
    private UUID id;

    /** The campaign. */
    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private Instant startsAt;

    @Column(nullable = false)
    private int minutes;

    /** The time zone it was planned in (an IANA name such as Europe/Stockholm): the campaign's clock. */
    @Column(nullable = false)
    private String timeZone;

    /** A line for the players ("Chapter 3: the crypt"); null for none. */
    private @Nullable String note;

    /** Its start before it was last moved; null when it was never moved. */
    private @Nullable Instant movedFrom;

    /** When it was canceled; null while it is on. The column keeps the spelling it was made with (V116). */
    @Column(name = "cancelled_at")
    private @Nullable Instant canceledAt;

    /** Its iCalendar SEQUENCE: raised whenever its time changes or it is canceled. */
    @Column(nullable = false)
    private int sequence;

    @Column(nullable = false)
    private Instant createdAt;

    /** When it was planned, or its time last changed, or it was canceled: what calendars have to catch up with. */
    @Column(nullable = false)
    private Instant changedAt;

    /** When anything of it last changed, its note too. */
    @Column(nullable = false)
    private Instant updatedAt;

    /** When the reminder the day before was posted in Discord, or passed over; null while it is still to come. */
    private @Nullable Instant dayRemindedAt;

    /** When the reminder two hours before was posted in Discord, or passed over; null while it is still to come. */
    private @Nullable Instant hoursRemindedAt;

    /** The players (participant ids) who said they can't make it. */
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "planned_session_absent", joinColumns = @JoinColumn(name = "planned_session_id"))
    @Column(name = "participant_id")
    private Set<UUID> absent = new HashSet<>();

    /**
     * A session planned at {@code now}. Its instants are kept to the microsecond, as the database keeps them: what is
     * sent right after saving is then what a reload gives, and a start sent again unchanged is not taken for a move.
     */
    public PlannedSession(UUID sessionId, Instant startsAt, int minutes, String timeZone, @Nullable String note, Instant now) {
        Instant at = micros(now);
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.startsAt = micros(startsAt);
        this.minutes = minutes;
        this.timeZone = timeZone;
        this.note = note;
        this.createdAt = at;
        this.changedAt = at;
        this.updatedAt = at;
    }

    /** When it ends. */
    public @NonNull Instant endsAt() {
        return startsAt.plus(minutes, ChronoUnit.MINUTES);
    }

    /** Whether it was canceled. */
    public boolean canceled() {
        return canceledAt != null;
    }

    /**
     * Moves it to start at another time, or last another length: calendars replace their copy, and its reminders come
     * again for the new time. Its note is set apart ({@link #setNote}), as a new note changes no calendar's time.
     *
     * @return whether its time changed
     */
    public boolean retime(Instant newStart, int length, Instant now) {
        Instant start = micros(newStart);
        boolean moved = !start.equals(startsAt);
        if (!moved && length == minutes) {
            return false;
        }
        if (moved) {
            movedFrom = startsAt;
            startsAt = start;
            dayRemindedAt = null;
            hoursRemindedAt = null;
        }
        minutes = length;
        sequence++;
        changedAt = micros(now);
        updatedAt = changedAt;
        return true;
    }

    /** Cancels it: it stays, marked so, until its start has passed. */
    public void cancel(Instant now) {
        canceledAt = micros(now);
        sequence++;
        changedAt = canceledAt;
        updatedAt = canceledAt;
    }

    /** The instant to the microsecond, as the database keeps it (some clocks, Linux's among them, give nanoseconds). */
    private static @NonNull Instant micros(Instant instant) {
        return instant.truncatedTo(ChronoUnit.MICROS);
    }
}
