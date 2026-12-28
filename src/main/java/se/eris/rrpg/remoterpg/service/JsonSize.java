package se.eris.rrpg.remoterpg.service;

import tools.jackson.core.JacksonException;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.json.JsonMapper;

/**
 * How much an imported file's JSON may hold: how many objects and lists, and how much of anything (names, values, and
 * the starts and ends of objects and lists). It is counted before anything is made of it, as what is made may take many
 * times the memory the file does: an empty object is two characters there, and compressed next to nothing.
 *
 * @param containers how many objects and lists
 * @param parts      how much of anything: a number is {@code number}, anything else two
 * @param number     one where numbers are read as numbers, which take about half the memory a text does; two where they
 *                   are read as texts
 */
record JsonSize(int containers, int parts, int number) {

    /**
     * A campaign or a map. More than the app exports within {@link Zips#MAX_CAMPAIGN_BYTES}, unless nearly all of that
     * is drawings with short numbers.
     */
    static final JsonSize CAMPAIGN = new JsonSize(1_000_000, 10_000_000, 1);
    /** The objects of an archive: many times those one may hold, each with all the walls it may have. */
    static final JsonSize OBJECTS = new JsonSize(100_000, 2_000_000, 1);
    /** A map file of another program: many times the points of the walls a map may have. */
    static final JsonSize VTT = new JsonSize(500_000, 5_000_000, 1);
    /** All the table files of one upload together: several hundred thousand rows, whose values are texts. */
    static final JsonSize TABLES = new JsonSize(1_000_000, 10_000_000, 2);
    /** One table, saved or in a file of an upload: as many rows as it may have, each with ten attributes and more. */
    static final JsonSize TABLE = new JsonSize(200_000, 2_000_000, 2);

    /** Refuses the {@code data}, called {@code name}, when it holds more. */
    void require(JsonMapper mapper, byte[] data, String name) {
        if (!new Room(this).takes(mapper, data)) {
            throw Errors.badRequest(name + " holds too much");
        }
    }

    /** What is left of a size, for one file or several together. For one thread. */
    static final class Room {

        private int containers;
        private int parts;
        private final int number;

        Room(JsonSize size) {
            containers = size.containers();
            parts = size.parts();
            number = size.number();
        }

        /**
         * Whether there is room for the {@code data} too, which it takes; once there was too little there is none for
         * anything. What is wrong with JSON that cannot be read is left to whoever reads it: they come no further than
         * the count did.
         */
        boolean takes(JsonMapper mapper, byte[] data) {
            if (containers < 0 || parts < 0) {
                return false;
            }
            try (JsonParser parser = mapper.createParser(data)) {
                for (JsonToken token = parser.nextToken(); token != null; token = parser.nextToken()) {
                    if (token.isStructStart()) {
                        containers--;
                    }
                    parts -= token.isNumeric() ? number : 2;
                    if (containers < 0 || parts < 0) {
                        return false;
                    }
                }
            } catch (JacksonException _) {
                // refused as it is read
            }
            return true;
        }
    }
}
