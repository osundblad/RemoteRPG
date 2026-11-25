package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * The light of an object that shines or a token that carries one: how far it reaches in squares, its {@code #rrggbb}
 * color, how bright it is (0.1 to 1), whether what blocks the view stops it, and whether it is lit. It counts on dark maps
 * only (see {@link GameMap#isDark()}).
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record Light(double range, String color, double intensity, boolean shadows, boolean lit) {
}
