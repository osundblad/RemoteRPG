package se.eris.rrpg.remoterpg.dto;

/** The color a map's Dyson hatching is drawn in, as #rrggbb; null for the colors of the walls it lies along. */
public record HatchingColorCommand(String color) {
}
