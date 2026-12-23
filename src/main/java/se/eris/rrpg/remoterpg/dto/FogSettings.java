package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

/**
 * Fog of war options of one map. {@code exploreAlongWay} is whether what a PC sees on its way is explored too; null
 * leaves it as it is.
 */
public record FogSettings(boolean fogEnabled, boolean autoRecalculateFog, @Nullable Boolean exploreAlongWay) {

    /** The settings with whether ways are explored left as it is. */
    public FogSettings(boolean fogEnabled, boolean autoRecalculateFog) {
        this(fogEnabled, autoRecalculateFog, null);
    }
}
