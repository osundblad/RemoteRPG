package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;
import java.time.Instant;
import java.util.UUID;

/**
 * A personal calendar feed: the planned sessions of a signed-in user's campaigns ({@code userId}), or of a guest's one
 * campaign ({@code participantId}), at an address with a secret token in it, which calendars fetch without signing in.
 * Its owner can replace it with a new one; the old address then shows an empty calendar for a while, and after that
 * answers Gone. The token is shown to its owner only, never logged.
 */
@Entity
@Table(name = "calendar_feed")
@Getter
@Setter
@NoArgsConstructor
public class CalendarFeed {

    @Id
    private UUID id;

    /** The secret in the address. */
    @Column(nullable = false)
    private String token;

    /** The signed-in user whose feed it is, with all their campaigns; null for a guest's. */
    private @Nullable UUID userId;

    /** The guest whose feed it is, with their one campaign; null for a signed-in user's. */
    private @Nullable UUID participantId;

    @Column(nullable = false)
    private Instant createdAt;

    /** When its owner made a new address in its place; null while it is the one in use. */
    private @Nullable Instant replacedAt;

    /** When Google's calendar last fetched it; null when it never did. */
    private @Nullable Instant googleFetchedAt;

    /** When any other calendar last fetched it; null when none did. */
    private @Nullable Instant otherFetchedAt;
    /**
     * How many times its user had been blocked when it was made (0 for a guest's): it shows their sessions only while
     * that is still so and they are not blocked, so one made before a block shows nothing after it, also once they are
     * let back in (see {@link AppUser#getTimesBlocked}).
     */
    @Column(nullable = false)
    private int timesBlocked;

    /**
     * For a place's feed, the user whose place it was when it was made (null for a guest's): it shows the place's
     * sessions only while the place is still theirs, so one made as a guest's shows nothing once a user has taken the
     * place over. Null for a user's own feed.
     */
    private @Nullable UUID placeUserId;

    public CalendarFeed(String token, @Nullable UUID userId, @Nullable UUID participantId, @Nullable UUID placeUserId,
                        int timesBlocked, Instant now) {
        this.id = UUID.randomUUID();
        this.token = token;
        this.userId = userId;
        this.participantId = participantId;
        this.placeUserId = placeUserId;
        this.timesBlocked = timesBlocked;
        this.createdAt = now;
    }
}
