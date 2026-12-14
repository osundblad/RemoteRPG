package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.With;

/**
 * The light of an object that shines or a token that carries one: how far it reaches in squares, its {@code #rrggbb}
 * color, how bright it is (0.1 to 1), whether what blocks the view stops it, and whether it is lit. It counts on dark maps
 * only (see {@link GameMap#isDark()}).
 *
 * <p>A light a token carries may burn out in in-game time (see {@link GameTime}): a torch burns for an hour. While lit,
 * {@code outAt} is when it goes out; while not lit, {@code left} is how long it has left to burn, 0 when it burnt out.
 * Going out unticks {@code lit}, so its reach and colour stay for the next one.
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
}
