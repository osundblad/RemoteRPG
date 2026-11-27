package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Wall;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * The limits of what is on a board, and the checks of the values commands bring, shared by the board commands, the
 * archive import and the map settings: every value a client sends is checked here before it is stored.
 */
public final class BoardValidation {

    private BoardValidation() {
    }

    static final double MAX_COORDINATE = 100_000;

    static final int MAX_STROKE_VALUES = 4_000;

    /** The widest stroke, in map pixels: about fourteen squares, as wide as the pen's widest setting. */
    public static final double MAX_STROKE_WIDTH = 1_000;

    /** The most points of one sweep of the eraser that erases parts of drawings; a longer one is sent in pieces. */
    static final int MAX_ERASE_POINTS = 256;

    /** The farthest that eraser reaches, in map pixels. */
    static final double MAX_ERASE_RADIUS = 1_000;

    static final int MAX_STROKES_PER_MAP = 5_000;

    public static final int MAX_PLAYER_STROKES_PER_MAP = 1_000;

    static final int MAX_TOKENS_PER_MAP = 500;

    public static final int MAX_TOKENS_PER_PLAYER = 10;

    static final int MAX_WALLS_PER_MAP = 2_000;

    static final int MAX_WALLS_PER_COMMAND = 128;

    /** The most stretches of one wall that can be erased at once. */
    static final int MAX_SPANS_PER_WALL = 1_000;

    static final int MAX_TURN = 9_999;

    /** The most turns a state can be set for. */
    static final int MAX_STATE_TURNS = 99;

    static final int MAX_VISION_RADIUS = 30;
    /** How far the weakest light reaches, in squares, and how bright the faintest is. */
    static final double MIN_LIGHT_RANGE = 0.5;
    static final double MIN_LIGHT_INTENSITY = 0.1;

    public static final int MAX_NOTES_PER_MAP = 200;

    static final int MAX_NOTE_TITLE = 100;

    static final int MAX_NOTE_TEXT = 10_000;

    static final int MAX_OBJECTS_PER_MAP = 500;

    static final double MIN_OBJECT_SIZE = 0.1;

    static final double MAX_OBJECT_SIZE = 50;

    private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$");

    /** A colour without see-through: walls, the grid, the background, lights. */
    static final Pattern SOLID_COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    static final int MIN_DOOR_THICKNESS = 4;

    static final int MAX_DOOR_THICKNESS = 40;

    public static void requireTurn(int turn) {
        if (turn < 1 || turn > MAX_TURN) {
            throw Errors.badRequest("Turn must be between 1 and " + MAX_TURN);
        }
    }

    static String noteTitle(String title) {
        String trimmed = title == null ? "" : title.trim();
        if (trimmed.isEmpty()) {
            trimmed = "Note";
        }
        if (trimmed.length() > MAX_NOTE_TITLE) {
            throw Errors.badRequest("Note title must be at most " + MAX_NOTE_TITLE + " characters");
        }
        return trimmed;
    }

    static String noteText(String text) {
        String value = text == null ? "" : text;
        if (value.length() > MAX_NOTE_TEXT) {
            throw Errors.badRequest("Note text is too long");
        }
        return value;
    }

    static String objectName(String name) {
        String trimmed = name == null ? "" : name.trim();
        if (trimmed.isEmpty() || trimmed.length() > 50) {
            throw Errors.badRequest("Object name must be 1-50 characters");
        }
        return trimmed;
    }

    /** A width or height in squares, kept to two decimals. */
    static double objectSize(double squares) {
        if (!Double.isFinite(squares) || squares < MIN_OBJECT_SIZE || squares > MAX_OBJECT_SIZE) {
            throw Errors.badRequest("Object size must be between " + MIN_OBJECT_SIZE + " and " + MAX_OBJECT_SIZE
                    + " squares");
        }
        return Math.round(squares * 100) / 100.0;
    }

    /** How opaque an object is drawn, from 0.1 to 1, kept to two decimals. */
    static double opacity(double opacity) {
        if (!Double.isFinite(opacity) || opacity < 0.1 || opacity > 1) {
            throw Errors.badRequest("Opacity must be between 0.1 and 1");
        }
        return Math.round(opacity * 100) / 100.0;
    }

    /** How far a PC sees inside darkness, in squares, or null for an object that is not darkness. */
    static Integer visionLimit(Integer squares) {
        if (squares != null && (squares < 0 || squares > MAX_VISION_RADIUS)) {
            throw Errors.badRequest("Vision in darkness must be between 0 and " + MAX_VISION_RADIUS + " squares");
        }
        return squares;
    }

    /** A light after checking it, its range to a tenth of a square and its brightness to two decimals; null for none. */
    static Light light(Light light) {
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
        if (light.color() == null || !SOLID_COLOR.matcher(light.color()).matches()) {
            throw Errors.badRequest("Light color must be a hex value like #aabbcc");
        }
        return new Light(Math.round(light.range() * 10) / 10.0, light.color().toLowerCase(Locale.ROOT),
                Math.round(light.intensity() * 100) / 100.0, light.shadows(), light.lit());
    }

    /** How far a token sees in the dark, in squares. */
    static int darkSight(int squares) {
        if (squares < 0 || squares > MAX_VISION_RADIUS) {
            throw Errors.badRequest("Dark sight must be between 0 and " + MAX_VISION_RADIUS + " squares");
        }
        return squares;
    }

    /** Refuses an angle that is no number (NaN, infinite); none ({@code null}) is fine. */
    static void requireRotation(Double degrees) {
        if (degrees != null && !Double.isFinite(degrees)) {
            throw Errors.badRequest("Rotation out of range");
        }
    }

    /** Any angle in degrees, as 0 (inclusive) to 360 (exclusive), kept to two decimals. */
    static double rotation(double degrees) {
        double normalized = Math.round(degrees * 100) / 100.0 % 360;
        return normalized < 0 ? normalized + 360 : normalized;
    }

    static void requireCoordinate(double value) {
        if (!Double.isFinite(value) || Math.abs(value) > MAX_COORDINATE) {
            throw Errors.badRequest("Coordinate out of range");
        }
    }

    /** Trims a description and caps it at 2000 characters (the database column limit). */
    static String description(String value) {
        if (value == null) {
            return "";
        }
        String trimmed = value.strip();
        return trimmed.length() > 2000 ? trimmed.substring(0, 2000) : trimmed;
    }

    /** A color as {@code #rrggbb}, or {@code #rrggbbaa} with an alpha byte for a see-through color. */
    static void requireColor(String color) {
        if (color == null || !COLOR.matcher(color).matches()) {
            throw Errors.badRequest("Color must be a hex value like #aabbcc or #aabbcc80");
        }
    }

    /** Walls are always drawn solid: their color is {@code #rrggbb}, without an alpha byte. */
    static void requireWallColor(String color) {
        if (color == null || !SOLID_COLOR.matcher(color).matches()) {
            throw Errors.badRequest("Wall color must be a hex value like #aabbcc");
        }
    }

    static double round(double value) {
        return Math.round(value * 100.0) / 100.0;
    }
}
