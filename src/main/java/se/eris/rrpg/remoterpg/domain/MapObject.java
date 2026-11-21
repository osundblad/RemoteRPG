package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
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
 * A picture placed on a map, such as a table, a chest or a cart, or a plain shape without one, such as a pillar. Players see
 * it, with its name and description, only once the GM has revealed it. The GM moves and rotates objects; players only when
 * {@link #playersCanMove} is set. Nobody moves a {@link #locked} object until the GM unlocks it.
 */
@Entity
// Only the columns that changed are written, so two changes at once to different fields (a player moving a token
// while the GM renames it) are both kept.
@DynamicUpdate
@Table(name = "map_object")
@Getter
@Setter
@NoArgsConstructor
public class MapObject extends NewEntity {

    public static final String DEFAULT_COLOR = "#808080";

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private UUID mapId;

    /** What it is called in the object list. */
    @Column(nullable = false)
    private String name;

    /** Markdown, shown to everybody who can see the object. */
    @Column(nullable = false, length = 2000)
    private String description = "";

    /** Null for an object without an image, drawn as a plain shape. */
    private UUID imageId;

    /**
     * A second picture drawn over the tokens, such as a tree's crown or a house's roof, and see-through while a token is
     * under it; null for none. An object with only this picture shows nothing beneath the tokens.
     */
    private UUID overheadImageId;

    /** As {@code #rrggbb} or, see-through, {@code #rrggbbaa}; the object is drawn in it when it has no image. */
    @Column(nullable = false, length = 9)
    private String color = DEFAULT_COLOR;

    /** The centre of the object, in board pixels. */
    @Column(nullable = false)
    private double x;

    @Column(nullable = false)
    private double y;

    /** Size in board squares, before rotation; fractions allowed. */
    @Column(nullable = false)
    private double width;

    @Column(nullable = false)
    private double height;

    /** Clockwise, in degrees from 0 (inclusive) to 360 (exclusive). */
    @Column(nullable = false)
    private double rotation;

    @Column(nullable = false)
    private boolean playersCanMove;

    /** Nobody, not even the GM, moves or turns it on the map; the GM can still change it in the editor. */
    @Column(nullable = false)
    private boolean locked;

    @Column(nullable = false)
    private boolean revealed;

    /** The PCs cannot see past it, but they do see the object itself once they see any of its sides. */
    @Column(nullable = false)
    private boolean blocksVision;

    /**
     * Darkness: a line of sight reaches at most this many squares into the object, whether the PC stands inside it or
     * looks in from outside; at 0 nothing in it is seen. Null for an ordinary object.
     */
    private Integer visionLimit;

    /** How opaque the object is drawn, from 0.1 (faint) to 1 (solid); its image too, if it has one. */
    @Column(nullable = false)
    private double opacity = 1;

    /** A disc instead of a rectangle; its diameter is {@link #width}, and {@link #height} is kept equal to it. */
    @Column(nullable = false)
    private boolean round;

    /** Objects with a higher stack order are drawn on top of those with a lower one. */
    @Column(nullable = false)
    private int stackOrder;

    @Column(nullable = false)
    private Instant createdAt;

    public MapObject(UUID sessionId, UUID mapId, String name, UUID imageId, double x, double y, double width,
                     double height, int stackOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.mapId = mapId;
        this.name = name;
        this.imageId = imageId;
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
        this.stackOrder = stackOrder;
        this.createdAt = Instant.now();
    }

    /** Whether the object is darkness, see {@link #visionLimit}. */
    public boolean isDarkness() {
        return visionLimit != null;
    }

    /** Whether moving, resizing or removing the object can change what the PCs see. */
    public boolean affectsVision() {
        return blocksVision || isDarkness();
    }

    /** Corners of the polygon that stands in for a round object's edge. */
    static final int ROUND_CORNERS = 24;

    /**
     * The corners of the rotated object, x0, y0, x1, y1, ... in board pixels, given the size of a square: four for a
     * rectangle, {@value #ROUND_CORNERS} around a round object.
     */
    public double[] outline(double squareSize) {
        return outline(x, y, width, height, rotation, round, squareSize);
    }

    /** {@link #outline(double)} for an object with the given centre, size (in squares), rotation and shape. */
    public static double[] outline(double x, double y, double width, double height, double rotation, boolean round,
                                   double squareSize) {
        if (round) {
            double radius = width * squareSize / 2;
            double[] outline = new double[2 * ROUND_CORNERS];
            for (int i = 0; i < ROUND_CORNERS; i++) {
                double angle = 2 * Math.PI * i / ROUND_CORNERS;
                outline[2 * i] = x + radius * Math.cos(angle);
                outline[2 * i + 1] = y + radius * Math.sin(angle);
            }
            return outline;
        }
        double halfWidth = width * squareSize / 2;
        double halfHeight = height * squareSize / 2;
        double radians = Math.toRadians(rotation);
        double cos = Math.cos(radians);
        double sin = Math.sin(radians);
        double[][] corners = {{-halfWidth, -halfHeight}, {halfWidth, -halfHeight}, {halfWidth, halfHeight},
                {-halfWidth, halfHeight}};
        double[] outline = new double[8];
        for (int i = 0; i < 4; i++) {
            outline[2 * i] = x + corners[i][0] * cos - corners[i][1] * sin;
            outline[2 * i + 1] = y + corners[i][0] * sin + corners[i][1] * cos;
        }
        return outline;
    }
}
