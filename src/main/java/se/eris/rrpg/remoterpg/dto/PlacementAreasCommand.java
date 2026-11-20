package se.eris.rrpg.remoterpg.dto;

/**
 * GM only: where the map puts new PCs, NPCs and objects, in board pixels. A null area goes back to the default, worked
 * out from the board's size.
 */
public record PlacementAreasCommand(AreaDto pcArea, AreaDto npcArea, AreaDto objectArea) {
}
