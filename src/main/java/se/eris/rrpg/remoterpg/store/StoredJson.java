package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.NonNull;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * JSON stored before JSON coming in was refused NUL (see {@link TextWithoutNul}), which may hold its escape: read
 * without it, as a NUL can be neither copied into a plain column, nor read by the app's mapper (an export imported
 * again, a generator's table rolled).
 */
public final class StoredJson {

    /** The escape of NUL in JSON text. */
    private static final String NUL_ESCAPE = "\\u0000";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private StoredJson() {
    }

    /**
     * The JSON text with NUL left out of every text and every name in it: the text itself when it holds no escape of
     * NUL (the database keeps no NUL as it is), or when it is no JSON (a table kept as it was uploaded because it
     * could not be read, which is never read as JSON either), else the same JSON written again.
     */
    public static @NonNull String withoutNul(@NonNull String json) {
        if (!json.contains(NUL_ESCAPE)) {
            return json;
        }
        try {
            return JSON.writeValueAsString(withoutNul(JSON.readTree(json)));
        } catch (JacksonException e) {
            return json;
        }
    }

    private static JsonNode withoutNul(JsonNode node) {
        if (node.isString()) {
            return JSON.getNodeFactory().stringNode(node.asString().replace("\0", ""));
        }
        if (node.isObject()) {
            ObjectNode kept = JSON.createObjectNode();
            node.properties().forEach(property -> kept.set(property.getKey().replace("\0", ""),
                    withoutNul(property.getValue())));
            return kept;
        }
        if (node.isArray()) {
            ArrayNode kept = JSON.createArrayNode();
            node.forEach(element -> kept.add(withoutNul(element)));
            return kept;
        }
        return node;
    }
}
