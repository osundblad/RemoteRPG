package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/**
 * A picture placed on a map, such as a table, a chest or a cart, or a plain shape without one, such as a pillar. Players see
 * it, with its name and description, only once the GM has revealed it. The GM moves and rotates objects; players only when
 * {@link #playersCanMove} is set. Nobody moves a {@link #locked} object until the GM unlocks it.
 */
@Getter
@Setter
@NoArgsConstructor
public class MapObject {

    public static final String DEFAULT_COLOR = "#808080";

    private UUID id;

    private UUID sessionId;

    private UUID mapId;

    /** What it is called in the object list. */
    private String name;

    /** Markdown, shown to everybody who can see the object. */
    private String description = "";

    /** Null for an object without an image, drawn as a plain shape. */
    private UUID imageId;

    /**
     * A second picture drawn over the tokens, such as a tree's crown or a house's roof, and see-through while a token is
     * under it; null for none. An object with only this picture shows nothing beneath the tokens.
     */
    private @Nullable UUID overheadImageId;

    /** As {@code #rrggbb} or, see-through, {@code #rrggbbaa}; the object is drawn in it when it has no image. */
    private String color = DEFAULT_COLOR;

    /** The center of the object, in board pixels. */
    private double x;

    private double y;

    /** Size in board squares, before rotation; fractions allowed. */
    private double width;

    private double height;

    /** Clockwise, in degrees from 0 (inclusive) to 360 (exclusive). */
    private double rotation;

    private boolean playersCanMove;

    /** Nobody, not even the GM, moves or turns it on the map; the GM can still change it in the editor. */
    private boolean locked;

    private boolean revealed;

    /** The PCs cannot see past it, but they do see the object itself once they see any of its sides. */
    private boolean blocksVision;

    /**
     * Darkness: a line of sight reaches at most this many squares into the object, whether the PC stands inside it or
     * looks in from outside; at 0 nothing in it is seen. Null for an ordinary object.
     */
    private Integer visionLimit;

    /** The light it gives; null for none. It shines whether the object is revealed or not, as darkness darkens. */
    private @Nullable Light light;

    /** What only some objects have, such as where stairs lead. */
    private ObjectAttributes attributes = ObjectAttributes.NONE;

    /** How opaque the object is drawn, from 0.1 (faint) to 1 (solid); its image too, if it has one. */
    private double opacity = 1;

    /** A disc instead of a rectangle; its diameter is {@link #width}, and {@link #height} is kept equal to it. */
    private boolean round;

    /** Objects with a higher stack order are drawn on top of those with a lower one. */
    private int stackOrder;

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

    /** Where it leads up and down; {@link Stairs#NONE} for an object that is no stairs. */
    public Stairs getStairs() {
        return attributes.stairs() == null ? Stairs.NONE : attributes.stairs();
    }

    /** Makes it stairs that lead there, or ({@link Stairs#NONE}) no stairs. */
    public void setStairs(Stairs stairs) {
        attributes = stairs.goNowhere() ? ObjectAttributes.NONE : new ObjectAttributes(stairs);
    }

    /** Whether the object is darkness, see {@link #visionLimit}. */
    public boolean isDarkness() {
        return visionLimit != null;
    }

    /** Whether the object is drawn as nothing: it has no picture, and its color is see-through. */
    public boolean showsNothing() {
        return imageId == null && overheadImageId == null && color.length() == 9 && color.endsWith("00");
    }

    /** Whether moving, resizing or removing the object can change what the PCs see. */
    public boolean affectsVision() {
        return blocksVision || isDarkness() || light != null;
    }

    /** Corners of the polygon that stands in for a round object's edge. */
    static final int ROUND_CORNERS = 24;

    /** The corners of a rectangle as fractions of its width and height from its center (see {@link ObjectFrame}). */
    private static final double[][] RECTANGLE = {{-0.5, -0.5}, {0.5, -0.5}, {0.5, 0.5}, {-0.5, 0.5}};

    /**
     * The corners of the rotated object, x0, y0, x1, y1, ... in board pixels, given the size of a square: four for a
     * rectangle, {@value #ROUND_CORNERS} around a round object.
     */
    public double[] outline(double squareSize) {
        return outline(x, y, width, height, rotation, round, squareSize);
    }

    /** {@link #outline(double)} for an object with the given center, size (in squares), rotation and shape. */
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
        ObjectFrame frame = new ObjectFrame(x, y, rotation, width, height);
        double[] outline = new double[2 * RECTANGLE.length];
        for (int i = 0; i < RECTANGLE.length; i++) {
            double[] corner = frame.toBoard(RECTANGLE[i][0], RECTANGLE[i][1], squareSize);
            outline[2 * i] = corner[0];
            outline[2 * i + 1] = corner[1];
        }
        return outline;
    }
}
