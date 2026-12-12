package se.eris.rrpg.remoterpg.dto;

/**
 * A campaign's pictures in numbers, for the Campaign page: how many there are, how many nothing of the campaign shows
 * (the app's own floor textures not counted), and how many bytes they take up (bytes several pictures show counted once).
 */
public record PicturesSummary(int count, int unused, long bytes) {
}
