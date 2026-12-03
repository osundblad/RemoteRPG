package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** The campaign's picture, one of its images, saved or as stored; null {@code imageId}: it has none. */
public record CampaignPictureRequest(UUID imageId) {
}
