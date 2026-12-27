package se.eris.rrpg.remoterpg.service;

import tools.jackson.core.JacksonException;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.json.JsonMapper;

/**
 * How much an imported file's JSON may hold: how many objects and lists, and how many of anything (names, values, and
 * the starts and ends of objects and lists). It is counted before anything is made of it, as what is made may take many
 * times the memory the file does: an empty object is two characters there, and compressed next to nothing.
 *
 * @param containers how many objects and lists
 * @param tokens     how many of anything
 */
record JsonSize(int containers, int tokens) {

    /**
     * A campaign or a map. More than the app exports within {@link Zips#MAX_CAMPAIGN_BYTES}, unless nearly all of that
     * is drawings.
     */
    static final JsonSize CAMPAIGN = new JsonSize(1_000_000, 5_000_000);
    /** The objects of an archive: many times those one may hold, each with all the walls it may have. */
    static final JsonSize OBJECTS = new JsonSize(100_000, 1_000_000);
    /** A map file of another program: many times the points of the walls a map may have. */
    static final JsonSize VTT = new JsonSize(500_000, 2_500_000);

    /**
     * Refuses the {@code data}, called {@code name}, when it holds more. What is wrong with JSON that cannot be read is
     * left to whoever reads it: they come no further than the count did.
     */
    void require(JsonMapper mapper, byte[] data, String name) {
        int containersLeft = containers;
        int tokensLeft = tokens;
        try (JsonParser parser = mapper.createParser(data)) {
            for (JsonToken token = parser.nextToken(); token != null; token = parser.nextToken()) {
                if (token.isStructStart()) {
                    containersLeft--;
                }
                if (--tokensLeft < 0 || containersLeft < 0) {
                    throw Errors.badRequest(name + " holds too much");
                }
            }
        } catch (JacksonException _) {
            // refused as it is read
        }
    }
}
