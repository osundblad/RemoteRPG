package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

/** What kind of place a {@link TravelSite} is: which sign it has on the map. */
public enum TravelSiteType {
    CITY, TOWN, VILLAGE, CASTLE, TEMPLE, RUIN, CAVE, DUNGEON, TOWER, CAMP, PORT, SHIPWRECK, LANDMARK;

    /** The kind in words, as "Cave": the name of a site that was given none. */
    public @NonNull String label() {
        return name().charAt(0) + name().substring(1).toLowerCase(java.util.Locale.ROOT);
    }
}
