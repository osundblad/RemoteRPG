package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.ImageType;

/**
 * What never changes of a campaign's picture.
 *
 * @param stored its type as stored, in which a floor's is a {@link ImageType#BACKGROUND}
 */
public record PictureKind(String contentType, ImageType stored) {
}
