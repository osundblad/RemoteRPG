package se.eris.rrpg.remoterpg.dto;

/**
 * What importing a Universal VTT file put on a map: its walls (those of obstacles counted apart), doors, windows and
 * lights, and how many lights were left out: without a place on the map, or more than it holds.
 */
public record VttImported(int walls, int obstacleWalls, int doors, int windows, int lights, int lightsLeftOut) {
}
