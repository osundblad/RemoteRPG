package se.eris.rrpg.remoterpg.fog;

/**
 * A light that is lit on a dark map: where it stands and how far it reaches, in board pixels, and whether what blocks the
 * view stops it.
 */
public record Lamp(double x, double y, double radius, boolean shadows) {
}
