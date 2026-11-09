package se.eris.rrpg.remoterpg.dto;

/**
 * How many whole squares (70 pixels each) to add on each side of the board; a negative number removes that many
 * squares from that side.
 */
public record ResizeMapCommand(int left, int top, int right, int bottom) {
}
