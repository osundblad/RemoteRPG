package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.fog.Polyline;
import se.eris.rrpg.remoterpg.domain.WallKind;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.Clock;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.SquareScale;
import se.eris.rrpg.remoterpg.domain.TokenSize;
import se.eris.rrpg.remoterpg.repository.MapPlayRepository;
import se.eris.rrpg.remoterpg.repository.PlayRepository;

import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * The limits of what is on a board, and the checks of the values commands bring, shared by the board commands, the
 * archive import and the map settings: every value a client sends is checked here before it is stored.
 */
public final class BoardValidation {

    private BoardValidation() {
    }

    /**
     * Refuses the id a client made for a new thing (so that it can remove the thing again to undo making it) when a
     * thing of the kind has it already, on any map of any campaign: saving with it would overwrite that thing and move
     * it here. The id of a thing that was deleted is taken for as long as an undo may bring it back. No id passes; it
     * is the server's to give.
     */
    static void requireNewId(PlayRepository<?> things, UndoStash undo, @Nullable UUID id, String taken) {
        if (id != null && (things.existsById(id) || !undo.isFree(things.kind(), id, () -> things.isCommitted(id)))) {
            throw Errors.badRequest(taken);
        }
    }

    /**
     * The thing of this id on the map, {@code what} it is called (e.g. "Token"): 400 without an id, 404 when the map
     * has none of that id.
     */
    static <E> E requireOnMap(MapPlayRepository<E> things, UUID id, UUID mapId, String what) {
        if (id == null) {
            throw Errors.badRequest(what + " id is required");
        }
        return things.findByIdAndMapId(id, mapId).orElseThrow(() -> Errors.notFound(what + " not found"));
    }

    static final double MAX_COORDINATE = 100_000;

    static final int MAX_STROKE_VALUES = 4_000;

    /** The widest stroke, in map pixels: about fourteen squares, as wide as the pen's widest setting. */
    public static final double MAX_STROKE_WIDTH = 1_000;

    /** The most points of one sweep of the eraser that erases parts of drawings; a longer one is sent in pieces. */
    static final int MAX_ERASE_POINTS = 256;
    /** The most waypoints one drag of a token goes by. */
    static final int MAX_WAYPOINTS = 32;

    /** The farthest that eraser reaches, in map pixels. */
    static final double MAX_ERASE_RADIUS = 1_000;

    static final int MAX_STROKES_PER_MAP = 5_000;
    /** The most drawings one command changes; the client sends more in batches. */
    static final int MAX_STROKES_PER_COMMAND = 128;

    public static final int MAX_PLAYER_STROKES_PER_MAP = 1_000;

    static final int MAX_TOKENS_PER_MAP = 500;

    public static final int MAX_TOKENS_PER_PLAYER = 10;

    static final int MAX_WALLS_PER_MAP = 2_000;
    /** How many points a wall may have between its ends. */
    static final int MAX_BENDS = 500;

    /** The longest a wall that bends may be along its lines, in board pixels: 70 times across the largest picture. */
    static final double MAX_BENT_LENGTH = 1_000_000;

    static final int MAX_WALLS_PER_COMMAND = 128;

    /** The most stretches of one wall that can be erased at once. */
    static final int MAX_SPANS_PER_WALL = 1_000;

    static final int MAX_TURN = 9_999;

    /** The most turns a state can be set for. */
    static final int MAX_STATE_TURNS = 99;

    static final int MAX_VISION_RADIUS = 30;
    /** How far above or below the ground a token may be, in squares: well past any flight a fight needs. */
    static final int MAX_ELEVATION = 999;
    /** How far the weakest light reaches, in squares, and how bright the faintest is. */
    static final double MIN_LIGHT_RANGE = 0.5;
    static final double MIN_LIGHT_INTENSITY = 0.1;
    /** The shortest and longest a light can burn for, in seconds of in-game time: a minute, and 30 days. */
    static final long MIN_BURN = 60;
    static final long MAX_BURN = 30 * GameTime.DAY;

    public static final int MAX_NOTES_PER_MAP = 200;

    /** The longest description a token keeps (see {@link #description}). */
    static final int MAX_DESCRIPTION = 2_000;

    static final int MAX_NOTE_TITLE = 100;

    static final int MAX_NOTE_TEXT = 10_000;

    /** The most handouts a campaign can have. */
    public static final int MAX_HANDOUTS_PER_CAMPAIGN = 200;

    /** The most clocks a campaign can have. */
    public static final int MAX_CLOCKS_PER_CAMPAIGN = 100;

    static final int MAX_OBJECTS_PER_MAP = 500;
    /** The most lights a map can have: one with every token and every object. */
    static final int MAX_LIGHTS_PER_MAP = MAX_TOKENS_PER_MAP + MAX_OBJECTS_PER_MAP;
    /** The most areas of darkness a map can have: every object. */
    static final int MAX_DARKNESS_PER_MAP = MAX_OBJECTS_PER_MAP;

    static final double MIN_OBJECT_SIZE = 0.1;

    static final double MAX_OBJECT_SIZE = 50;

    private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$");

    /** A color without see-through: walls, the grid, the background, lights. */
    static final Pattern SOLID_COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    static final int MIN_DOOR_THICKNESS = 4;

    static final int MAX_DOOR_THICKNESS = 40;

    /** The widths medium and thick walls may be set to: thicker than a thin wall (5), at most 80 pixels. */
    static final int MIN_WALL_THICKNESS = 6;

    static final int MAX_WALL_THICKNESS = 80;

    /** The longest name of an object, in characters. */
    static final int MAX_OBJECT_NAME = 50;

    /** The longest token label, in characters. */
    static final int MAX_TOKEN_LABEL = 50;

    public static void requireTurn(int turn) {
        if (turn < 1 || turn > MAX_TURN) {
            throw Errors.badRequest("Turn must be between 1 and " + MAX_TURN);
        }
    }

    /** Refuses a number of turns a state lasts outside 1 to {@link #MAX_STATE_TURNS}. */
    static void requireStateTurns(int turns) {
        if (turns < 1 || turns > MAX_STATE_TURNS) {
            throw Errors.badRequest("Turns must be between 1 and " + MAX_STATE_TURNS);
        }
    }

    /**
     * A name (of a campaign, a map, a token in an archive) as people see it ({@link VisibleText}: no control or
     * direction characters, nothing that shows as nothing at its ends): 1 to {@code max} characters, else refused with
     * "{@code what} must be 1-{@code max} characters".
     */
    static String name(@Nullable String value, int max, String what) {
        String stripped = VisibleText.cleaned(value);
        if (stripped.isEmpty() || stripped.length() > max) {
            throw Errors.badRequest(what + " must be 1-" + max + " characters");
        }
        return stripped;
    }

    /** Refuses a stroke width that is no number or outside 0.5 to {@link #MAX_STROKE_WIDTH} map pixels. */
    static void requireStrokeWidth(double width) {
        if (!Double.isFinite(width) || width < 0.5 || width > MAX_STROKE_WIDTH) {
            throw Errors.badRequest("Stroke width must be from 0.5 to " + (int) MAX_STROKE_WIDTH);
        }
    }

    /** Refuses a wall thickness outside {@link #MIN_WALL_THICKNESS} to {@link #MAX_WALL_THICKNESS} pixels. */
    static void requireWallThickness(int pixels) {
        if (pixels < MIN_WALL_THICKNESS || pixels > MAX_WALL_THICKNESS) {
            throw Errors.badRequest("A wall thickness must be between " + MIN_WALL_THICKNESS + " and "
                    + MAX_WALL_THICKNESS + " pixels");
        }
    }

    /** Refuses a door thickness outside {@link #MIN_DOOR_THICKNESS} to {@link #MAX_DOOR_THICKNESS} pixels. */
    static void requireDoorThickness(int pixels) {
        if (pixels < MIN_DOOR_THICKNESS || pixels > MAX_DOOR_THICKNESS) {
            throw Errors.badRequest("The door thickness must be between " + MIN_DOOR_THICKNESS + " and "
                    + MAX_DOOR_THICKNESS + " pixels");
        }
    }

    /**
     * Refuses a square whose size is no number, 0 or less, or above {@link SquareScale#MAX_SIZE}, or whose unit is
     * longer than {@link SquareScale#MAX_UNIT} characters.
     */
    static void requireScale(SquareScale scale) {
        if (!Double.isFinite(scale.size()) || scale.size() <= 0 || scale.size() > SquareScale.MAX_SIZE) {
            throw Errors.badRequest("A square must be longer than 0 and at most " + (int) SquareScale.MAX_SIZE);
        }
        if (scale.unit().length() > SquareScale.MAX_UNIT) {
            throw Errors.badRequest("A unit may be at most " + SquareScale.MAX_UNIT + " characters");
        }
    }

    /** A token's label, trimmed: 1 to {@link #MAX_TOKEN_LABEL} characters. */
    static String tokenLabel(@Nullable String label) {
        String trimmed = label == null ? "" : label.trim();
        if (trimmed.isEmpty() || trimmed.length() > MAX_TOKEN_LABEL) {
            throw Errors.badRequest("Token label must be 1-" + MAX_TOKEN_LABEL + " characters");
        }
        return trimmed;
    }

    /** How far a token sees, in squares: 0 to {@link #MAX_VISION_RADIUS}. */
    static int visionRadius(int squares) {
        if (squares < 0 || squares > MAX_VISION_RADIUS) {
            throw Errors.badRequest("Vision must be between 0 and " + MAX_VISION_RADIUS + " squares");
        }
        return squares;
    }

    /** Refuses a wall whose ends are off the board or less than a pixel apart. */
    static void requireWallSegment(double x1, double y1, double x2, double y2) {
        requireCoordinate(x1);
        requireCoordinate(y1);
        requireCoordinate(x2);
        requireCoordinate(y2);
        if (Math.hypot(x2 - x1, y2 - y1) < 1) {
            throw Errors.badRequest("Wall is too short");
        }
    }

    /**
     * Checks a wall that may bend: {@code bends} are the points between its ends (x, y, x, y, ...), null or none for a
     * straight one. Only a plain wall bends, at most {@link #MAX_BENDS} times and as long as {@link #MAX_BENT_LENGTH}, and no
     * two points next to each other are the same as they are kept; its ends may be, which makes it a ring.
     */
    static void requireWallLine(WallKind kind, double x1, double y1, @Nullable List<Double> bends, double x2,
                                double y2) {
        if (bends == null || bends.isEmpty()) {
            requireWallSegment(x1, y1, x2, y2);
            return;
        }
        if (kind != WallKind.WALL) {
            throw Errors.badRequest("Only plain walls can bend");
        }
        PointValues.require(bends, 2 * MAX_BENDS, "Invalid bends of a wall");
        requireCoordinate(x1);
        requireCoordinate(y1);
        requireCoordinate(x2);
        requireCoordinate(y2);
        Polyline line = Polyline.of(round(x1), round(y1), rounded(bends), round(x2), round(y2));
        if (line.lines().stream().anyMatch(s -> s.length() == 0) || line.length() < 1) {
            throw Errors.badRequest("Wall is too short");
        }
        if (line.length() > MAX_BENT_LENGTH) {
            throw Errors.badRequest("Wall is too long");
        }
    }

    /** The points, kept to two decimals as {@link #round} does; none for null. */
    static double @NonNull [] rounded(@Nullable List<Double> points) {
        return points == null ? new double[0] : points.stream().mapToDouble(BoardValidation::round).toArray();
    }

    /**
     * A color without see-through ({@code #rrggbb}), in lower case. One that is not is refused with
     * "{@code what} must be a hex value like #aabbcc".
     */
    static @NonNull String solidColor(String color, String what) {
        if (color == null || !SOLID_COLOR.matcher(color).matches()) {
            throw Errors.badRequest(what + " must be a hex value like #aabbcc");
        }
        return color.toLowerCase(Locale.ROOT);
    }

    static String noteTitle(@Nullable String title) {
        String trimmed = title == null ? "" : title.trim();
        if (trimmed.isEmpty()) {
            trimmed = "Note";
        }
        if (trimmed.length() > MAX_NOTE_TITLE) {
            throw Errors.badRequest("Note title must be at most " + MAX_NOTE_TITLE + " characters");
        }
        return trimmed;
    }

    static String noteText(@Nullable String text) {
        String value = text == null ? "" : text;
        if (value.length() > MAX_NOTE_TEXT) {
            throw Errors.badRequest("Note text is too long");
        }
        return value;
    }

    /** A handout's title, trimmed: "Handout" when blank, as a note's is "Note". */
    static String handoutTitle(@Nullable String title) {
        String trimmed = title == null ? "" : title.trim();
        if (trimmed.isEmpty()) {
            trimmed = "Handout";
        }
        if (trimmed.length() > MAX_NOTE_TITLE) {
            throw Errors.badRequest("Handout title must be at most " + MAX_NOTE_TITLE + " characters");
        }
        return trimmed;
    }

    /** A handout's player or GM text: none is empty, and it may be as long as a note's. */
    static String handoutText(@Nullable String text) {
        String value = text == null ? "" : text;
        if (value.length() > MAX_NOTE_TEXT) {
            throw Errors.badRequest("Handout text is too long");
        }
        return value;
    }

    /** A clock's name, trimmed: "Clock" when blank, at most as long as a note's title. */
    static String clockName(@Nullable String name) {
        String trimmed = name == null ? "" : name.trim();
        if (trimmed.isEmpty()) {
            trimmed = "Clock";
        }
        if (trimmed.length() > MAX_NOTE_TITLE) {
            throw Errors.badRequest("Clock name must be at most " + MAX_NOTE_TITLE + " characters");
        }
        return trimmed;
    }

    /** How many segments a clock is cut into: from {@link Clock#MIN_SEGMENTS} to {@link Clock#MAX_SEGMENTS}. */
    static int clockSegments(int segments) {
        if (segments < Clock.MIN_SEGMENTS || segments > Clock.MAX_SEGMENTS) {
            throw Errors.badRequest("A clock has from " + Clock.MIN_SEGMENTS + " to " + Clock.MAX_SEGMENTS
                    + " segments");
        }
        return segments;
    }

    static String objectName(@Nullable String name) {
        String trimmed = name == null ? "" : name.trim();
        if (trimmed.isEmpty() || trimmed.length() > MAX_OBJECT_NAME) {
            throw Errors.badRequest("Object name must be 1-" + MAX_OBJECT_NAME + " characters");
        }
        return trimmed;
    }

    /** A width or height in squares, kept to two decimals. */
    static double objectSize(double squares) {
        if (!Double.isFinite(squares) || squares < MIN_OBJECT_SIZE || squares > MAX_OBJECT_SIZE) {
            throw Errors.badRequest("Object size must be between " + MIN_OBJECT_SIZE + " and " + MAX_OBJECT_SIZE
                    + " squares");
        }
        return round(squares);
    }

    /** How opaque an object is drawn, from 0.1 to 1, kept to two decimals. */
    static double opacity(double opacity) {
        if (!Double.isFinite(opacity) || opacity < 0.1 || opacity > 1) {
            throw Errors.badRequest("Opacity must be between 0.1 and 1");
        }
        return round(opacity);
    }

    /** How far a PC sees inside darkness, in squares, or null for an object that is not darkness. */
    static Integer visionLimit(@Nullable Integer squares) {
        if (squares != null && (squares < 0 || squares > MAX_VISION_RADIUS)) {
            throw Errors.badRequest("Vision in darkness must be between 0 and " + MAX_VISION_RADIUS + " squares");
        }
        return squares;
    }

    /** A light after checking it, its range to a tenth of a square and its brightness to two decimals; null for none. */
    static @Nullable Light light(@Nullable Light light) {
        if (light == null) {
            return null;
        }
        if (!Double.isFinite(light.range()) || light.range() < MIN_LIGHT_RANGE || light.range() > MAX_VISION_RADIUS) {
            throw Errors.badRequest("A light must reach between " + MIN_LIGHT_RANGE + " and " + MAX_VISION_RADIUS
                    + " squares");
        }
        if (!Double.isFinite(light.intensity()) || light.intensity() < MIN_LIGHT_INTENSITY || light.intensity() > 1) {
            throw Errors.badRequest("Brightness must be between " + MIN_LIGHT_INTENSITY + " and 1");
        }
        String color = solidColor(light.color(), "Light color");
        Long burnsFor = light.burnsFor();
        if (burnsFor != null && (burnsFor < MIN_BURN || burnsFor > MAX_BURN)) {
            throw Errors.badRequest("A light burns for between a minute and " + MAX_BURN / GameTime.DAY + " days");
        }
        // when it goes out, and how long it has left, follow from the time (see TimeKeeper.burning)
        return new Light(Math.round(light.range() * 10) / 10.0, color, round(light.intensity()), light.shadows(),
                light.lit(), burnsFor, null, null);
    }

    /** The light of an object after checking it ({@link #light}): an object's light never burns out. */
    static @Nullable Light objectLight(Light light) {
        Light checked = light(light);
        return checked == null ? null : checked.withBurnsFor(null);
    }

    /** How far a token sees in the dark, in squares. */
    static int darkSight(int squares) {
        if (squares < 0 || squares > MAX_VISION_RADIUS) {
            throw Errors.badRequest("Dark sight must be between 0 and " + MAX_VISION_RADIUS + " squares");
        }
        return squares;
    }

    /** Refuses an angle that is no number (NaN, infinite); none ({@code null}) is fine. */
    static void requireRotation(@Nullable Double degrees) {
        if (degrees != null && !Double.isFinite(degrees)) {
            throw Errors.badRequest("Rotation out of range");
        }
    }

    /** Any angle in degrees, as 0 (inclusive) to 360 (exclusive), kept to two decimals. */
    static double rotation(double degrees) {
        double normalized = round(degrees) % 360;
        return normalized < 0 ? normalized + 360 : normalized;
    }

    /** A coordinate moved back within where anything can be placed, if it was outside. */
    static double onBoard(double value) {
        return Math.clamp(value, -MAX_COORDINATE, MAX_COORDINATE);
    }

    static void requireCoordinate(double value) {
        if (!Double.isFinite(value) || Math.abs(value) > MAX_COORDINATE) {
            throw Errors.badRequest("Coordinate out of range");
        }
    }

    /**
     * The waypoints of a drag, checked: none for null, refused when there are more than {@link #MAX_WAYPOINTS}, one is
     * missing or one lies out of range.
     */
    static @NonNull List<BoardPoint> waypoints(@Nullable List<BoardPoint> waypoints) {
        if (waypoints == null) {
            return List.of();
        }
        if (waypoints.size() > MAX_WAYPOINTS) {
            throw Errors.badRequest("A drag may go by at most " + MAX_WAYPOINTS + " waypoints");
        }
        for (BoardPoint point : waypoints) {
            if (point == null) {
                throw Errors.badRequest("Waypoint is required");
            }
            requireCoordinate(point.x());
            requireCoordinate(point.y());
        }
        return List.copyOf(waypoints);
    }

    /** Refuses a height above or below the ground of more than {@link #MAX_ELEVATION} squares. */
    static int elevation(int squares) {
        if (squares < -MAX_ELEVATION || squares > MAX_ELEVATION) {
            throw Errors.badRequest("Above the ground must be between -" + MAX_ELEVATION + " and " + MAX_ELEVATION
                    + " squares");
        }
        return squares;
    }

    /** A height above the ground a measure or template sends: none is the ground, more is refused as above. */
    static int elevationOrGround(@Nullable Integer squares) {
        return squares == null ? 0 : elevation(squares);
    }

    /**
     * How far above or below the ground a map lets PCs and NPCs go ({@code name} says which), in squares: refused when
     * below 0 or above {@link #MAX_ELEVATION}.
     */
    static int elevationLimit(int squares, String name) {
        if (squares < 0 || squares > MAX_ELEVATION) {
            throw Errors.badRequest(name + " must be between 0 and " + MAX_ELEVATION + " squares");
        }
        return squares;
    }

    /** As {@link #elevationLimit}, but none (from an archive made before maps had the limits) is 0. */
    static int elevationLimitOrNone(@Nullable Integer squares, String name) {
        return squares == null ? 0 : elevationLimit(squares, name);
    }

    /** A token's size (see {@link TokenSize}): {@code orElse} when not given; refused when not one of the sizes. */
    static double tokenSize(@Nullable Double size, double orElse) {
        if (size == null) {
            return orElse;
        }
        if (!TokenSize.valid(size)) {
            throw Errors.badRequest("Size must be 0.5, 1, 2, 3 or 4");
        }
        return size;
    }

    /** Trims a description and caps it at {@link #MAX_DESCRIPTION} characters (the database column limit). */
    static String description(@Nullable String value) {
        if (value == null) {
            return "";
        }
        String trimmed = value.strip();
        return trimmed.length() > MAX_DESCRIPTION ? trimmed.substring(0, MAX_DESCRIPTION) : trimmed;
    }

    /** A color as {@code #rrggbb}, or {@code #rrggbbaa} with an alpha byte for a see-through color. */
    static void requireColor(String color) {
        if (color == null || !COLOR.matcher(color).matches()) {
            throw Errors.badRequest("Color must be a hex value like #aabbcc or #aabbcc80");
        }
    }

    /**
     * A wall's color, in lower case: {@code #rrggbb}, or {@code #rrggbbaa} with an alpha byte for a see-through wall
     * (00: not drawn at all, as the walls a building's picture already shows, though it still blocks the view). One
     * that is not is refused with "{@code what} must be a hex value like #aabbcc or #aabbcc80".
     */
    static @NonNull String wallColor(String color, String what) {
        if (color == null || !COLOR.matcher(color).matches()) {
            throw Errors.badRequest(what + " must be a hex value like #aabbcc or #aabbcc80");
        }
        return color.toLowerCase(Locale.ROOT);
    }

    /** Refuses a wall color that is none (see {@link #wallColor}). */
    static void requireWallColor(String color) {
        wallColor(color, "Wall color");
    }

    /** The value kept to two decimals. */
    static double round(double value) {

        return Math.round(value * 100.0) / 100.0;
    }

    /**
     * Whether a whole number is at most {@code most} from zero either way. {@code Math.abs} does not tell: the lowest
     * int has no positive counterpart, and stays negative.
     */
    static boolean within(int value, int most) {
        return value >= -most && value <= most;
    }
}
