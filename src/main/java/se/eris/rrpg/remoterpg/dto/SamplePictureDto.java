package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.ImageType;

/**
 * A sample picture that comes with the app, without its bytes: its key, its name, what it is for (a token or a map's
 * background) and its size in pixels.
 */
public record SamplePictureDto(String key, String name, ImageType type, String contentType, int width, int height) {
}
