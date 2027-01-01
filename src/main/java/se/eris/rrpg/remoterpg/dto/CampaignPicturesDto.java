package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * A campaign's pictures for its Pictures page, newest first, with the campaign's name for the page's heading, and how
 * many pixels the shorter side of a token's picture is made at most there.
 */
public record CampaignPicturesDto(String campaignName, int tokenPictureSize, List<CampaignPictureDto> pictures) {
}
