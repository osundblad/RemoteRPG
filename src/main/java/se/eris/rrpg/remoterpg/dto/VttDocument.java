package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.util.List;

/**
 * A map as a Universal VTT file holds it, but for its picture, which the client paints: it adds {@code image} and the
 * resolution's {@code pixels_per_grid}. Places are in squares from the map's top left corner.
 */
public record VttDocument(double format, Resolution resolution,
                          @JsonProperty("line_of_sight") List<List<Point>> lineOfSight,
                          @JsonProperty("objects_line_of_sight") List<List<Point>> objectsLineOfSight,
                          List<Portal> portals, List<Lamp> lights, Environment environment, String software) {

    public static final double FORMAT = 0.3;

    public record Point(double x, double y) {
    }

    public record Resolution(@JsonProperty("map_origin") Point origin, @JsonProperty("map_size") Point size) {
    }

    /** A light: how far it reaches in squares, its color as {@code aarrggbb}, and whether walls stop it. */
    public record Lamp(Point position, double range, double intensity, String color, boolean shadows) {
    }

    /** How light it is without the lights ({@code aarrggbb}), and whether the picture has the lights painted in. */
    public record Environment(@JsonProperty("baked_lighting") boolean bakedLighting,
                              @JsonProperty("ambient_light") String ambientLight) {
    }

    /** A door, or ({@code closed} false) a window. {@code rotation} is in radians. */
    public record Portal(Point position, List<Point> bounds, double rotation, boolean closed, boolean freestanding) {
    }
}
