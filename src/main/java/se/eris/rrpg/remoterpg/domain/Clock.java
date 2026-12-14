package se.eris.rrpg.remoterpg.domain;

import java.time.Instant;
import java.util.UUID;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * A clock of a campaign, on no map: a named circle of {@link #segments} the GM fills one at a time, for a danger coming
 * closer ("Guards alerted 3/6") or a goal getting nearer ("Win the Duke's trust"). The players see nothing of it until
 * the GM shows it; a shown one may be pinned on the board, and may be one the players fill too.
 */
@Getter
@Setter
@NoArgsConstructor
public class Clock {

    /** The fewest and the most segments a clock may have. */
    public static final int MIN_SEGMENTS = 2;
    public static final int MAX_SEGMENTS = 12;

    private UUID id;

    private UUID sessionId;

    private String name = "";

    /** How many segments the circle is cut into. */
    private int segments = 4;

    /** How many of them are filled, from 0 to {@link #segments}. */
    private int filled;

    private ClockKind kind = ClockKind.DANGER;

    /** Whether the players see it. */
    private boolean shown;

    /** Whether it is on the board (for the players only while it is shown too), rather than only in the Clocks list. */
    private boolean pinned;

    /** Whether the players may fill it too, while it is shown. */
    private boolean playersFill;

    private Instant createdAt;

    public Clock(UUID id, UUID sessionId, String name, int segments, ClockKind kind, boolean shown) {
        this.id = id;
        this.sessionId = sessionId;
        this.name = name;
        this.segments = segments;
        this.kind = kind;
        this.shown = shown;
        this.createdAt = Instant.now();
    }

    /** Whether every segment is filled. */
    public boolean isFull() {
        return filled >= segments;
    }

}
