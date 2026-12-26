package se.eris.rrpg.remoterpg.dto;

/**
 * What is on a travel map, all its hexes row by row, each layer as Base64 bytes (see {@code TravelMap}). For the players
 * a hex they have not explored has terrain 0, no vegetation, the usual altitude and only the rivers and roads it shares
 * with an explored one.
 */
public record TravelDto(int columns, int rows, byte[] terrain, byte[] vegetation, byte[] altitude, byte[] lines,
                        byte[] explored) {
}
