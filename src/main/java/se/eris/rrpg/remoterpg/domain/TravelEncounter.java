package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * What the party may meet in some of a travel map's hexes: where, how likely it is in each hex, and the table that says
 * what. In a hex the most specific one counts, and only that: the one for what grows there, else for its terrain, else
 * the one for anywhere.
 *
 * @param terrain    the terrain it is for; null for any
 * @param vegetation what grows where it is; null for any (not given together with a terrain)
 * @param percent    how likely it is in each hex, from 1 to 100
 * @param projectId  the table project the table is in, one the campaign links to; null for no table
 * @param table      the table rolled for what it is; null for none: the GM makes it up
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record TravelEncounter(@Nullable TravelTerrain terrain, @Nullable TravelVegetation vegetation, int percent,
                              @Nullable UUID projectId, @Nullable String table) {

    /** Whether the two are for the same hexes. */
    public boolean samePlace(@NonNull TravelEncounter other) {
        return terrain == other.terrain && vegetation == other.vegetation;
    }

    /** How specific it is in a hex of that land, the higher the more; 0 when it is not for such a hex. */
    int fits(@NonNull TravelTerrain ground, @NonNull TravelVegetation growing) {
        if (vegetation != null) {
            return vegetation == growing ? 3 : 0;
        }
        if (terrain != null) {
            return terrain == ground ? 2 : 0;
        }
        return 1;
    }
}
