package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.Comparator;
import java.util.List;
import java.util.Objects;

/**
 * What the GM has chosen for a travel map, kept with its other options (see {@link MapRules}); an option missing in the
 * JSON, as one from before it existed, gets its default.
 *
 * @param exploredAround how many hexes around the party are explored as it comes to a hex, 0 for that hex alone
 *                       (default 1)
 * @param times          how long the hexes take to travel, the one thing of these the players are told
 * @param encounters     what the party may meet on the way, one at most for each kind of hex (default none)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record TravelRules(Integer exploredAround, TravelTimes times, List<TravelEncounter> encounters) {

    /** The most {@link #exploredAround} may be. */
    public static final int MAX_EXPLORED_AROUND = 5;

    public static final TravelRules DEFAULT = new TravelRules(null, null, null);

    public TravelRules {
        exploredAround = exploredAround == null ? 1 : exploredAround;
        times = times == null ? TravelTimes.DEFAULT : times;
        encounters = encounters == null ? List.of() : encounters.stream().filter(Objects::nonNull).toList();
    }

    /** What the party may meet in a hex of that land; null for nothing. */
    public @Nullable TravelEncounter encounterIn(@NonNull TravelTerrain ground, @NonNull TravelVegetation growing) {
        return encounters.stream().filter(encounter -> encounter.fits(ground, growing) > 0)
                .max(Comparator.comparingInt(encounter -> encounter.fits(ground, growing))).orElse(null);
    }
}
