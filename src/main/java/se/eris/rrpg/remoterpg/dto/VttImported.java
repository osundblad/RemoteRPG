package se.eris.rrpg.remoterpg.dto;

/**
 * What importing a Universal VTT file put on a map: its walls, its obstacles as objects (those it
 * had no room for are walls), doors, windows and lights, and how many lights were left out: without a place on the map, or more than it holds.
 */
public record VttImported(int walls, int obstacles, int doors, int windows, int lights, int lightsLeftOut) {
}
