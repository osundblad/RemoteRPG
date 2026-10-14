package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/**
 * One map of a campaign, with everything on it: tokens, drawings, walls and the fog. Players only know about
 * maps the GM has revealed.
 */
@Entity
@Table(name = "game_map")
@Getter
@Setter
@NoArgsConstructor
public class GameMap {

    public static final int DEFAULT_WIDTH = 2100;
    public static final int DEFAULT_HEIGHT = 1400;

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private String name;

    private UUID mapImageId;

    /** Board size in pixels, as reported by the GM's client when the image is set. Fog bitmaps cover this area. */
    @Column(nullable = false)
    private int worldWidth = DEFAULT_WIDTH;

    @Column(nullable = false)
    private int worldHeight = DEFAULT_HEIGHT;

    /**
     * Position of the board's top left corner, in pixels and always whole squares. It is negative once the board has
     * grown up or left; tokens, walls, drawings and the picture keep their coordinates.
     */
    @Column(name = "origin_x", nullable = false)
    private int originX;

    @Column(name = "origin_y", nullable = false)
    private int originY;

    /** Whether the square grid is drawn over the map, for everybody. */
    @Column(nullable = false)
    private boolean showGrid = true;

    /** The picture is drawn at this multiple of its natural size, from the top left corner of the board. */
    @Column(nullable = false)
    private double imageScale = 1.0;

    /** Position of the picture's top left corner on the board, in pixels. */
    @Column(name = "image_offset_x", nullable = false)
    private int imageOffsetX;

    @Column(name = "image_offset_y", nullable = false)
    private int imageOffsetY;

    /** How strongly the grid lines show, from 0.05 to 1.0. */
    @Column(nullable = false)
    private double gridOpacity = 0.5;

    /** Color of the grid lines as {@code #rrggbb}. */
    @Column(nullable = false, length = 7)
    private String gridColor = "#ffffff";

    /** GM option: hide unexplored areas, and NPC tokens and drawings the PCs cannot see, from the players. */
    @Column(nullable = false)
    private boolean fogEnabled;

    /** GM option: recalculate the field of vision and explored areas whenever the PCs or walls change. */
    @Column(nullable = false)
    private boolean autoRecalculateFog;

    /** Whether the players know about this map and can see it. */
    @Column(nullable = false)
    private boolean revealed;

    @Column(nullable = false)
    private int sortOrder;

    @Column(nullable = false)
    private Instant createdAt;

    public GameMap(UUID sessionId, String name, int sortOrder, boolean revealed) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.sortOrder = sortOrder;
        this.revealed = revealed;
        this.createdAt = Instant.now();
    }
}
