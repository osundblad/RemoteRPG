package se.eris.rrpg.remoterpg.service;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Locale;
import java.util.zip.ZipEntry;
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
    private static final long MAX_BYTES = ArchiveService.MAX_IMAGE_BYTES / 3 * 4 + 10L * 1024 * 1024;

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

    /** A file as read: what it holds, and the name it had. */
    record Named(String name, VttFile file) {
    }

    /** The map {@code in} holds, as the file itself or as the only one in a ZIP archive. */
    static Named read(JsonMapper json, String filename, InputStream in) {
        try {
            byte[] data = in.readAllBytes();
            return Zips.isZip(data) ? unpacked(json, data) : new Named(filename, parse(json, data));
        } catch (IOException | IllegalArgumentException e) {
            throw Errors.badRequest("Could not read the file");
        }
    }

    private static Named unpacked(JsonMapper json, byte[] archive) throws IOException {
        String name = null;
        byte[] data = null;
        int files = 0;
        try (ZipInputStream zip = Zips.open(new ByteArrayInputStream(archive))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                String path = entry.getName().replace('\\', '/');
                if (++files > ArchiveService.MAX_FILES) {
                    throw Errors.badRequest("The archive has more than " + ArchiveService.MAX_FILES + " files");
                }
                if (entry.isDirectory() || ImageService.isHidden(path) || !isVtt(path)) {
                    continue;
                }
                if (data != null) {
                    throw Errors.badRequest("The archive holds several maps; unpack it and import them one at a time");
                }
                name = path;
                data = ArchiveService.readAtMost(zip, MAX_BYTES, path);
            }
        }
        if (data == null) {
            throw Errors.badRequest("The archive holds no .dd2vtt, .df2vtt or .uvtt file");
        }
        return new Named(name, parse(json, data));
    }

    private static boolean isVtt(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        return EXTENSIONS.stream().anyMatch(lower::endsWith);
    }

    private static VttFile parse(JsonMapper json, byte[] data) {
        VttFile file;
        try {
            file = json.readValue(data, VttFile.class);
        } catch (JacksonException e) {
            throw Errors.badRequest("The file is not a Universal VTT (dd2vtt) map");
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
