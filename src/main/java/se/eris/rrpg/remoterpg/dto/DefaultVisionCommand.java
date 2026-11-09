package se.eris.rrpg.remoterpg.dto;

/** Sets the vision, in squares, that PCs on a map get when their vision is activated. */
public record DefaultVisionCommand(int visionRadius) {
}
