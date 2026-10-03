package se.eris.rrpg.remoterpg.dto;

/** The new size of the board in pixels (70 per square). */
public record ResizeMapCommand(int width, int height) {
}
