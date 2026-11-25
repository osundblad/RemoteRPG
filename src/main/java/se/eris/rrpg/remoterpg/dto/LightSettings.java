package se.eris.rrpg.remoterpg.dto;

/**
 * GM only: whether the map is dark, what it looks like where nothing lights it, whether its picture is lit already, and how
 * bright the ambient light must be, in percent, for the PCs to see some way without lights (null keeps what it is).
 */
public record LightSettings(boolean dark, String ambientLight, boolean bakedLighting, Integer ambientSight) {

    public LightSettings(boolean dark, String ambientLight, boolean bakedLighting) {
        this(dark, ambientLight, bakedLighting, null);
    }
}
