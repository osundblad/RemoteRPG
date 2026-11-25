package se.eris.rrpg.remoterpg.dto;

/**
 * What importing a Universal VTT file put on a map: its walls (those of obstacles counted apart) and doors. {@code lights}
 * is how many lights were left out, as a board has none.
 */
public record VttImported(int walls, int obstacleWalls, int doors, int lights) {
}
