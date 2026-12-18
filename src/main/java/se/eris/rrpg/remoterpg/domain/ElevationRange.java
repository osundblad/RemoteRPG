package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

/**
 * How far below and above the ground a map lets the PCs and NPCs on it go, in whole squares of where their feet are
 * ({@link GameMap#getDeepestBelow()}, {@link GameMap#getHighestAbove()}); 0 and 0 keeps everybody on the ground, which
 * is always within it. The GM may put a PC/NPC outside it; from there the players only bring it back toward it.
 *
 * @param deepest how far below the ground, in squares (0 or more)
 * @param highest how far above the ground, in squares (0 or more)
 */
public record ElevationRange(int deepest, int highest) {

    /** The range the map lets its PCs and NPCs go within. */
    public static @NonNull ElevationRange of(GameMap map) {
        return new ElevationRange(map.getDeepestBelow(), map.getHighestAbove());
    }

    /** Whether a PC/NPC at this height above the ground (below it when negative) is within the range. */
    public boolean contains(int elevation) {
        return elevation >= -deepest && elevation <= highest;
    }

    /** The height within the range nearest to this one. */
    public int nearest(int elevation) {
        return Math.clamp(elevation, -deepest, highest);
    }

    /**
     * Where a player who asks for {@code wanted} gets a PC/NPC that is at {@code now}: as near to it as the range
     * allows, or, from outside the range, as near as no further out than it is now.
     */
    public int toward(int now, int wanted) {
        return Math.clamp(wanted, Math.min(-deepest, now), Math.max(highest, now));
    }

    /**
     * Where a PC/NPC at this height goes when the map's range becomes {@code next}: one that was within this range
     * moves to the nearest height within the new one; one outside it was put there by the GM and stays.
     */
    public int moved(int elevation, ElevationRange next) {
        return contains(elevation) ? next.nearest(elevation) : elevation;
    }
}
