package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.Nullable;

/**
 * What only some objects have, kept as JSON on the object (as {@link MapRules} are on the map), so something new needs
 * no new column: what is missing is null, and an object with none of it keeps nothing.
 *
 * @param stairs where it leads up and down; null for an object that is no stairs
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonIgnoreProperties(ignoreUnknown = true)
public record ObjectAttributes(@Nullable Stairs stairs) {

    /** Those of an ordinary object. */
    public static final ObjectAttributes NONE = new ObjectAttributes(null);

    /** Whether the object has none. */
    public boolean holdNothing() {
        return stairs == null || stairs.goNowhere();
    }
}
