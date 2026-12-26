package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * What the GM has chosen for a travel map, kept with its other options (see {@link MapRules}); an option missing in the
 * JSON, as one from before it existed, gets its default.
 *
 * @param exploredAround how many hexes around the party are explored as it comes to a hex, 0 for that hex alone
 *                       (default 1)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record TravelRules(Integer exploredAround) {

    /** The most {@link #exploredAround} may be. */
    public static final int MAX_EXPLORED_AROUND = 5;

    public static final TravelRules DEFAULT = new TravelRules(null);

    public TravelRules {
        exploredAround = exploredAround == null ? 1 : exploredAround;
    }
}
