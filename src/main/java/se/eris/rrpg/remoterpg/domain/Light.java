package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.With;
import org.jspecify.annotations.Nullable;

/**
 * The light of an object that shines or a token that carries one: how far it reaches in squares, its {@code #rrggbb}
 * color, how bright it is (0.1 to 1), whether what blocks the view stops it, and whether it is lit. It counts on dark maps
 * only (see {@link GameMap#isDark()}).
 *
 * <p>A light a token carries may burn out in in-game time (see {@link GameTime}): a torch burns for an hour. While lit,
 * {@code outAt} is when it goes out; while not lit, {@code left} is how long it has left to burn, 0 when it burnt out.
 * Going out unticks {@code lit}, so its reach and color stay for the next one.
 *
 * @param burnsFor how long it burns from new, in seconds of in-game time; null when it burns for ever (the GM's)
 * @param outAt    while lit and burning down: the in-game time it goes out, in seconds from Day 1 at 00:00
 * @param left     while not lit: how long it has left to burn, in seconds, 0 for burnt out; null for a new one
 */
@With
@JsonIgnoreProperties(ignoreUnknown = true)
public record Light(double range, String color, double intensity, boolean shadows, boolean lit, Long burnsFor,
                    Long outAt, Long left) {

    /** A light that burns for ever. */
    public Light(double range, String color, double intensity, boolean shadows, boolean lit) {
        this(range, color, intensity, shadows, lit, null, null, null);
    }

    /** Whether it burnt out: not lit, with no time left to burn. */
    public boolean burntOut() {
        return !lit && burnsFor != null && left != null && left <= 0;
    }

    /**
     * A new light in place of this one: lit, burning for as long as it burns from new from {@code now}, or for ever
     * while the time is not kept ({@code now} null).
     */
    public Light relit(@Nullable Long now) {
        boolean burns = burnsFor != null && now != null;
        return withLit(true).withOutAt(burns ? now + burnsFor : null).withLeft(null);
    }

    /**
     * The light as those get it who may not see the in-game time: without when it goes out or what it has left, which
     * would tell them the time or how much of it has passed; only that it burnt out, when it did.
     */
    public Light withoutTime() {
        return withOutAt(null).withLeft(burntOut() ? left : null);
    }

    /** How long it has left to burn at {@code now}, in seconds; null for as long as a new one. */
    public @Nullable Long leftAt(@Nullable Long now) {
        if (burnsFor == null) {
            return null;
        }
        if (!lit) {
            return left;
        }
        return outAt == null || now == null ? null : Math.max(0, outAt - now);
    }
}
