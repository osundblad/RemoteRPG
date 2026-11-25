package se.eris.rrpg.remoterpg.dto;

/** GM only: whether the map is dark, what it looks like where nothing lights it, and whether its picture is lit already. */
public record LightSettings(boolean dark, String ambientLight, boolean bakedLighting) {
}
