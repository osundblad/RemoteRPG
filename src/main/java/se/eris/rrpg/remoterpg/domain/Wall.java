package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.time.Instant;
import java.util.UUID;

/**
 * A line that blocks vision: a solid wall, a door or window that only blocks while closed, or a secret door. Players
 * only ever learn about doors and windows, and only about those in explored areas.
 */
@Getter
@Setter
@NoArgsConstructor
public class Wall {

    private UUID id;

    private UUID sessionId;

    private UUID mapId;

    private double x1;

    private double y1;

    private double x2;

    private double y2;

    private WallKind kind;

    private boolean doorOpen;

    /** Secret doors only: the GM has revealed it, so it now works as an ordinary (closed or open) door. */
    private boolean revealed;

    /** The color the GM drew it in ({@code #rrggbb}); null for the default look. */
    private @Nullable String color;

    /** How thick it is drawn, centered on its line; only the look (see {@link WallThickness}). */
    private WallThickness thickness = WallThickness.THIN;

    /** How its free ends are drawn; only the look (see {@link WallCap}). */
    private WallCap cap = WallCap.ROUND;

    /**
     * The object it belongs to, such as the house whose wall, door or window it is: it follows the object when that
     * is moved, turned, resized, duplicated or deleted. Null for a wall of its own.
     */
    private UUID objectId;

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

    /** Whether it stops the PCs' sight: everything but an open door or window (see {@link WallKind#blocksVision}). */
    public boolean blocksVision() {
        return kind == null || kind.blocksVision(revealed, doorOpen);
    }

    /**
     * Whether it stops a token, on a map whose walls stop the players' tokens: walls, closed doors, secret doors not
     * found, and windows, open or not.
     */
    public boolean blocksTokens() {
        return kind == WallKind.WINDOW || blocksVision();
    }

    /** Something that can be opened and closed: a door, a window, or a secret door that has been revealed. */
    @SuppressWarnings("BooleanMethodIsAlwaysInverted")
    public boolean isOpenable() {
        return kind != null && kind.opens(revealed);
    }

    /** Reveals a secret door; it is closed afterwards and works as an ordinary door but stays dashed. */
    public void reveal() {
        if (kind == WallKind.SECRET_DOOR) {
            revealed = true;
            doorOpen = false;
        }
    }

    /** Hides a found secret door again: closed, a secret door the players see as a plain wall until it is found anew. */
    public void hide() {
        if (kind == WallKind.SECRET_DOOR) {
            revealed = false;
            doorOpen = false;
        }
    }

    public @NonNull Segment segment() {
        return new Segment(x1, y1, x2, y2);
    }

    public double length() {
        return Math.hypot(x2 - x1, y2 - y1);
    }
}
