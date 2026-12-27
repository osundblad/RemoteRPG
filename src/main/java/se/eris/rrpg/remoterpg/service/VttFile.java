package se.eris.rrpg.remoterpg.service;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import org.jspecify.annotations.NonNull;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import java.util.zip.ZipInputStream;

/**
 * A map in the Universal VTT format, as Dungeondraft and others export it: JSON with the picture in base64. Places are
 * in squares. The lists hold polylines; {@code portals} are doors and windows. Read leniently: what is not used is passed over.
 *
 * @param image decoded from its base64 as it is read, never held as one string, which Jackson would refuse when long
 */
@JsonIgnoreProperties(ignoreUnknown = true)
record VttFile(Resolution resolution,
               @JsonProperty("line_of_sight") List<List<Point>> lineOfSight,
               @JsonProperty("objects_line_of_sight") List<List<Point>> objectsLineOfSight,
               List<Portal> portals, List<Lamp> lights, Environment environment, byte[] image) {

    /** The most one file in an archive may unpack to: a picture of the most an image may be, in base64. */
    private static final long MAX_BYTES = Zips.MAX_IMAGE_BYTES / 3 * 4 + 10L * 1024 * 1024;

    /** What is read of an archive: its maps, only one of which may be there, each of at most {@link #MAX_BYTES}. */
    private static final Zips.Limits LIMITS = new Zips.Limits(Zips.MAX_FILES, MAX_BYTES, Long.MAX_VALUE);

    /** The names such a file may have: Dungeondraft's own, and those of others that write the format. */
    private static final List<String> EXTENSIONS = List.of(".dd2vtt", ".df2vtt", ".uvtt");

    /** A place, in squares from the top left corner of what {@code map_origin} is given in. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Point(Double x, Double y) {
    }

    /** Where the map starts and how large it is, in squares, and how many of the picture's pixels a square is. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Resolution(@JsonProperty("map_origin") Point origin, @JsonProperty("map_size") Point size,
                      @JsonProperty("pixels_per_grid") Double pixelsPerSquare) {
    }

    /**
     * A door from one end of {@code bounds} to the other; one that is not closed does not block the view, and is a
     * window (Dungeondraft writes it so, and other virtual tabletops read it so).
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Portal(List<Point> bounds, Boolean closed) {
    }

    /** A light: how far it reaches in squares, its color as {@code aarrggbb}, and whether walls stop it. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Lamp(Point position, Double range, Double intensity, String color, Boolean shadows) {
    }

    /** How light it is without the lights ({@code aarrggbb}), and whether the picture has the lights painted in. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Environment(@JsonProperty("baked_lighting") Boolean bakedLighting,
                       @JsonProperty("ambient_light") String ambientLight) {
    }

    /** The file could not be read at all. */
    static final String UNREADABLE = "Could not read the file";
    /** A ZIP archive without a map file in it. */
    static final String NO_MAP_IN_ARCHIVE = "The archive holds no .dd2vtt, .df2vtt or .uvtt file";
    /** A file that is not a map: not JSON, or not of the format. */
    static final String NOT_A_MAP = "The file is not a Universal VTT (dd2vtt) map";

    /** A file as read: what it holds, and the name it had. */
    record Named(String name, VttFile file) {
    }

    /** The map {@code in} holds, as the file itself or as the only one in a ZIP archive. */
    static @NonNull Named read(JsonMapper json, String filename, InputStream in) {
        try {
            byte[] data = in.readAllBytes();
            return Zips.isZip(data) ? unpacked(json, data) : new Named(filename, parse(json, data));
        } catch (IOException | IllegalArgumentException e) {
            throw Errors.badRequest(UNREADABLE);
        }
    }

    /** A map file found in an archive, not read yet. */
    private record Unread(String name, byte[] data) {
    }

    private static @NonNull Named unpacked(JsonMapper json, byte[] archive) throws IOException {
        List<Unread> found = new ArrayList<>();
        try (ZipInputStream zip = Zips.open(new ByteArrayInputStream(archive))) {
            Zips.forEachFile(zip, LIMITS, path -> !ImageService.isHidden(path) && isVtt(path), (path, data) -> {
                if (!found.isEmpty()) {
                    throw Errors.badRequest("The archive holds several maps; unpack it and import them one at a time");
                }
                found.add(new Unread(path, data));
            });
        }
        if (found.isEmpty()) {
            throw Errors.badRequest(NO_MAP_IN_ARCHIVE);
        }
        return new Named(found.getFirst().name(), parse(json, found.getFirst().data()));
    }

    private static boolean isVtt(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        return EXTENSIONS.stream().anyMatch(lower::endsWith);
    }

    private static VttFile parse(JsonMapper json, byte[] data) {
        JsonSize.VTT.require(json, data, "The file");
        VttFile file;
        try {
            file = json.readValue(data, VttFile.class);
        } catch (JacksonException e) {
            throw Errors.badRequest(NOT_A_MAP);
        }
        if (file == null || file.resolution() == null || file.resolution().size() == null
                || file.resolution().size().x() == null || file.resolution().size().y() == null) {
            throw Errors.badRequest("The file is not a Universal VTT (dd2vtt) map: it does not say how large it is");
        }
        if (file.image() == null || file.image().length == 0) {
            throw Errors.badRequest("The file holds no picture");
        }
        return file;
    }
}
