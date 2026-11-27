package se.eris.rrpg.remoterpg.domain;

/**
 * A rectangle of a map, in board pixels, where new PCs, NPCs or objects are put. A map without one of its own uses a
 * default worked out from the board's size (in the client): its area is null then, and its columns all null.
 */
public record PlacementArea(int x, int y, int width, int height) {
}
