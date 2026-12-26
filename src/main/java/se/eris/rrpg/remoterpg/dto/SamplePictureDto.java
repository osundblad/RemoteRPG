package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.ImageType;

import java.util.List;

/**
 * A sample picture that comes with the app, without its bytes: its key, its name, what it is for (a token or a map's
 * background), its size in pixels and the image library's labels on it.
 */
public record SamplePictureDto(String key, String name, ImageType type, String contentType, int width, int height,
                               List<LibraryImageDto.Label> labels) {

    /** The same sample with these labels. */
    public SamplePictureDto withLabels(List<LibraryImageDto.Label> labels) {
        return new SamplePictureDto(key, name, type, contentType, width, height, labels);
    }
}
