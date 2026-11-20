package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.AttributeOverride;
import jakarta.persistence.AttributeOverrides;
import jakarta.persistence.Column;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.DynamicUpdate;

import java.time.Instant;
import java.util.UUID;

/**
 * One map of a campaign, with everything on it: tokens, drawings, walls and the fog. Players only know about
 * maps the GM has revealed.
 */
@Entity
// Only the columns that changed are written, so two changes at once to different fields (a player moving a token
// while the GM renames it) are both kept.
@DynamicUpdate
@Table(name = "game_map")
@Getter
@Setter
@NoArgsConstructor
public class GameMap extends NewEntity {

    public static final int DEFAULT_WIDTH = 2100;
    public static final int DEFAULT_HEIGHT = 1400;
    public static final String DEFAULT_BACKGROUND_COLOR = "#2b2d36";
    public static final int DEFAULT_VISION_RADIUS = 6;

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
     * grown up or left, positive once it has shrunk from there; tokens, walls, drawings and the picture keep their
     * coordinates.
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

    /** Color of the board as {@code #rrggbb}, shown wherever the background picture does not cover it. */
    @Column(nullable = false, length = 7)
    private String backgroundColor = DEFAULT_BACKGROUND_COLOR;

    /** GM option: hide unexplored areas, and NPC tokens and drawings the PCs cannot see, from the players. */
    @Column(nullable = false)
    private boolean fogEnabled;

    /** GM option: recalculate the field of vision and explored areas whenever the PCs or walls change. */
    @Column(nullable = false)
    private boolean autoRecalculateFog;

    /** Vision, in squares, a PC gets when its vision is activated without choosing a range. */
    @Column(nullable = false)
    private int defaultVisionRadius = DEFAULT_VISION_RADIUS;

    /** GM option: count turns and mark the PCs and NPCs that have acted in the current one. */
    @Column(nullable = false)
    private boolean turnsEnabled;

    /** The current turn, from 1. */
    @Column(nullable = false)
    private int turn = 1;

    /** GM option: show the PCs' and NPCs' states (stunned, prone, ...) and let them be set. */
    @Column(nullable = false)
    private boolean statesEnabled;

    /** GM option: how many turns a state has left is shown to the GM only, not to the players. */
    @Column(nullable = false)
    private boolean stateTurnsGmOnly = true;

    /** Whether the players know about this map and can see it. */
    @Column(nullable = false)
    private boolean revealed;

    @Column(nullable = false)
    private int sortOrder;

    /** Where new PCs are put; null for the default area (see {@link PlacementArea}). */
    @Embedded
    @AttributeOverrides({
            @AttributeOverride(name = "x", column = @Column(name = "pc_area_x")),
            @AttributeOverride(name = "y", column = @Column(name = "pc_area_y")),
            @AttributeOverride(name = "width", column = @Column(name = "pc_area_width")),
            @AttributeOverride(name = "height", column = @Column(name = "pc_area_height"))})
    private PlacementArea pcArea;

    /** Where new NPCs are put; null for the default area. */
    @Embedded
    @AttributeOverrides({
            @AttributeOverride(name = "x", column = @Column(name = "npc_area_x")),
            @AttributeOverride(name = "y", column = @Column(name = "npc_area_y")),
            @AttributeOverride(name = "width", column = @Column(name = "npc_area_width")),
            @AttributeOverride(name = "height", column = @Column(name = "npc_area_height"))})
    private PlacementArea npcArea;

    /** Where new objects are put; null for the default area. */
    @Embedded
    @AttributeOverrides({
            @AttributeOverride(name = "x", column = @Column(name = "object_area_x")),
            @AttributeOverride(name = "y", column = @Column(name = "object_area_y")),
            @AttributeOverride(name = "width", column = @Column(name = "object_area_width")),
            @AttributeOverride(name = "height", column = @Column(name = "object_area_height"))})
    private PlacementArea objectArea;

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
