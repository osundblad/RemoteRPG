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
import org.hibernate.annotations.DynamicUpdate;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.time.Instant;
import java.util.UUID;

/**
 * A line that blocks vision: a solid wall, a door or window that only blocks while closed, or a secret door. Players
 * only ever learn about doors and windows, and only about those in explored areas.
 */
@Entity
// Only the columns that changed are written, so two changes at once to different fields (a player moving a token
// while the GM renames it) are both kept.
@DynamicUpdate
@Table(name = "wall")
@Getter
@Setter
@NoArgsConstructor
public class Wall extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private UUID mapId;

    @Column(nullable = false)
    private double x1;

    @Column(nullable = false)
    private double y1;

    @Column(nullable = false)
    private double x2;

    @Column(nullable = false)
    private double y2;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private WallKind kind;

    @Column(nullable = false)
    private boolean doorOpen;

    /** Secret doors only: the GM has revealed it, so it now works as an ordinary (closed or open) door. */
    @Column(nullable = false)
    private boolean revealed;

    /** The colour the GM drew it in ({@code #rrggbb}); null for the default look. */
    private String color;

    /**
     * The object it belongs to, such as the house whose wall, door or window it is: it follows the object when that
     * is moved, turned, resized, duplicated or deleted. Null for a wall of its own.
     */
    private UUID objectId;

    @Column(nullable = false)
    private Instant createdAt;

    public Wall(UUID sessionId, UUID mapId, double x1, double y1, double x2, double y2, WallKind kind) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.mapId = mapId;
        this.x1 = x1;
        this.y1 = y1;
        this.x2 = x2;
        this.y2 = y2;
        this.kind = kind;
        this.createdAt = Instant.now();
    }

    public boolean blocksVision() {
        return !isOpenable() || !doorOpen;
    }

    /** Something that can be opened and closed: a door, a window, or a secret door that has been revealed. */
    public boolean isOpenable() {
        return kind == WallKind.DOOR || kind == WallKind.WINDOW || (kind == WallKind.SECRET_DOOR && revealed);
    }

    /** Reveals a secret door; it is closed afterwards and works as an ordinary door but stays dashed. */
    public void reveal() {
        if (kind == WallKind.SECRET_DOOR) {
            revealed = true;
            doorOpen = false;
        }
    }

    public Segment segment() {
        return new Segment(x1, y1, x2, y2);
    }

    public double length() {
        return Math.hypot(x2 - x1, y2 - y1);
    }
}
