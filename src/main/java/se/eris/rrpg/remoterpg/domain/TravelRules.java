package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * What the GM has chosen for a travel map, kept with its other options (see {@link MapRules}); an option missing in the
 * JSON, as one from before it existed, gets its default.
 *
 * @param exploredAround how many hexes around the party are explored as it comes to a hex, 0 for that hex alone
 *                       (default 1)
 * @param times          how long the hexes take to travel, the one thing of these the players are told
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record TravelRules(Integer exploredAround, TravelTimes times) {

    /** The most {@link #exploredAround} may be. */
    public static final int MAX_EXPLORED_AROUND = 5;

    public static final TravelRules DEFAULT = new TravelRules(null, null);

    public TravelRules {
        exploredAround = exploredAround == null ? 1 : exploredAround;
        times = times == null ? TravelTimes.DEFAULT : times;
    }
}
