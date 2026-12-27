package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/**
 * One map of a campaign, with everything on it: tokens, drawings, walls and the fog. Players only know about
 * maps the GM has revealed.
 */
@Getter
@Setter
@NoArgsConstructor
public class GameMap {

    public static final int DEFAULT_WIDTH = 2100;
    public static final int DEFAULT_HEIGHT = 1400;
    public static final String DEFAULT_BACKGROUND_COLOR = "#2b2d36";
    public static final int DEFAULT_VISION_RADIUS = 6;
    public static final String DEFAULT_AMBIENT_LIGHT = "#1c1e2c";
    public static final int DEFAULT_AMBIENT_SIGHT = 25;

    private UUID id;

    private UUID sessionId;

    private String name;

    private UUID mapImageId;

    /** Board size in pixels, as reported by the GM's client when the image is set. Fog bitmaps cover this area. */
    private int worldWidth = DEFAULT_WIDTH;

    private int worldHeight = DEFAULT_HEIGHT;

    /**
     * Position of the board's top left corner, in pixels and always whole squares. It is negative once the board has
     * grown up or left, positive once it has shrunk from there; tokens, walls, drawings and the picture keep their
     * coordinates.
     */
    private int originX;

    private int originY;

    /** Whether the square grid is drawn over the map, for everybody. */
    private boolean showGrid = true;

    /** The picture is drawn at this multiple of its natural size, from the top left corner of the board. */
    private double imageScale = 1.0;

    /** Position of the picture's top left corner on the board, in pixels. */
    private int imageOffsetX;

    private int imageOffsetY;

    /** How strongly the grid lines show, from 0.05 to 1.0. */
    private double gridOpacity = 0.5;

    /** Color of the grid lines as {@code #rrggbb}. */
    private String gridColor = "#ffffff";

    /** Color of the board as {@code #rrggbb}, shown wherever the background picture does not cover it. */
    private String backgroundColor = DEFAULT_BACKGROUND_COLOR;

    /** GM option: hide unexplored areas, and NPC tokens and drawings the PCs cannot see, from the players. */
    private boolean fogEnabled;

    /** GM option: recalculate the field of vision and explored areas whenever the PCs or walls change. */
    private boolean autoRecalculateFog;

    /**
     * GM option: while the fog follows the PCs by itself, the players also explore what a PC could see on its way to
     * where it was moved, not only from there; a way through a wall explores nothing but its end.
     */
    private boolean exploreAlongWay = true;

    /** Vision, in squares, a PC gets when its vision is activated without choosing a range. */
    private int defaultVisionRadius = DEFAULT_VISION_RADIUS;

    /** GM option: the map is dark: the PCs see only what is lit, or within their dark sight. */
    private boolean dark;

    /** What a dark map looks like where nothing lights it, as {@code #rrggbb}: black for pitch dark, white for day. */
    private String ambientLight = DEFAULT_AMBIENT_LIGHT;

    /** How bright the ambient light must be, in percent, for the PCs to see some way without lights. */
    private int ambientSight = DEFAULT_AMBIENT_SIGHT;

    /** The picture has its lights and shadows painted in, so none are drawn over it; light still decides what is seen. */
    private boolean bakedLighting;

    /** GM option: the rock outside the walls is drawn with Dyson hatching, as on Dyson Logos's maps. */
    private boolean hatching;

    /** The color the hatching is drawn in (#rrggbb); null for the colors of the walls it lies along. */
    private @Nullable String hatchingColor;

    /** GM option: how long a square is on this map, such as 1 km on a map of a land; null for the campaign's. */
    private @Nullable SquareScale scale;

    /**
     * GM option: where tokens may be put down on this map, for everyone; null for the campaign's (from before each map
     * had its own).
     */
    private @Nullable TokenSnap tokenSnap;

    /**
     * GM option: how far above the ground the PCs and NPCs on this map may go, in squares of where their feet are; 0
     * keeps them from leaving it (see {@link ElevationRange}).
     */
    private int highestAbove;

    /**
     * GM option: walls, closed doors and windows stop the tokens the players drag across them (see {@link WallStop});
     * on for a new map, off for those from before the option.
     */
    private boolean wallsStopTokens;

    /**
     * GM option: where walls stop the players' tokens, a token dragged past one goes round the walls the player knows of
     * by the shortest way (worked out by the player's client, sent as waypoints, which the server checks as any).
     */
    private boolean wallsRouteTokens = true;

    /** GM option: how far below the ground the PCs and NPCs on this map may go, in squares; 0 keeps them above it. */
    private int deepestBelow;

    /** GM option: whether the map's grid is squares or hexes. */
    private GridShape gridShape = GridShape.SQUARES;

    /** What the map is for; never changed once it is made. */
    private MapKind kind = MapKind.BOARD;

    /** What the GM has chosen for a travel map; means nothing on another. */
    private TravelRules travelRules = TravelRules.DEFAULT;

    /** GM option: count turns and mark the PCs and NPCs that have acted in the current one. */
    private boolean turnsEnabled;

    /** The current turn, from 1. */
    private int turn = 1;

    /** GM option: show the PCs' and NPCs' states (stunned, prone, ...) and let them be set. */
    private boolean statesEnabled;

    /** GM option: how many turns a state has left is shown to the GM only, not to the players. */
    private boolean stateTurnsGmOnly = true;

    /**
     * The fight on this map, while there is one (see {@link Combat}); null otherwise. Only a campaign that uses
     * initiative starts one.
     */
    private @Nullable Combat combat;

    /** Whether the players know about this map and can see it. */
    private boolean revealed;

    private int sortOrder;

    /** Where new PCs are put; null for the default area (see {@link PlacementArea}). */
    private @Nullable PlacementArea pcArea;

    /** Where new NPCs are put; null for the default area. */
    private @Nullable PlacementArea npcArea;

    /** Where new objects are put; null for the default area. */
    private @Nullable PlacementArea objectArea;

    private Instant createdAt;

    public GameMap(UUID sessionId, String name, int sortOrder, boolean revealed) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.sortOrder = sortOrder;
        this.revealed = revealed;
        this.createdAt = Instant.now();
        this.wallsStopTokens = true;
    }

    /** Whether the whole party travels over it as one, hex by hex: a map without tokens, walls and fog of war. */
    public boolean isTravel() {
        return kind == MapKind.TRAVEL;
    }

    /** Makes a new map a travel map, as large as its hexes. */
    public void becomeTravelMap(TravelGrid grid) {
        kind = MapKind.TRAVEL;
        gridShape = grid.shape();
        worldWidth = grid.width();
        worldHeight = grid.height();
    }

    /** How bright a {@code #rrggbb} color looks, from 0 (black) to 1 (white). */
    public static double brightness(String color) {
        int rgb = Integer.parseInt(color.substring(1), 16);
        return (0.299 * (rgb >> 16) + 0.587 * (rgb >> 8 & 0xff) + 0.114 * (rgb & 0xff)) / 255;
    }

    /**
     * How far, in squares, a PC seeing {@code vision} squares sees what nothing lights on this map when it is dark: half
     * its vision when the ambient light is bright enough, else nothing.
     */
    public int ambientVision(int vision) {
        return Math.round(100 * brightness(ambientLight)) >= ambientSight ? (vision + 1) / 2 : 0;
    }

    /** Makes the picture, drawn at {@code scale}, the background, and the board {@code width} by {@code height}. */
    public void becomePicture(UUID imageId, double scale, int width, int height) {
        mapImageId = imageId;
        imageScale = scale;
        imageOffsetX = 0;
        imageOffsetY = 0;
        originX = 0; // the board becomes the picture again
        originY = 0;
        worldWidth = width;
        worldHeight = height;
    }
}
