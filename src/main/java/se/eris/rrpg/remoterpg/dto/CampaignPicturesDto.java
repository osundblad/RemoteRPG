package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/** A campaign's pictures for its Pictures page, newest first, with the campaign's name for the page's heading. */
public record CampaignPicturesDto(String campaignName, List<CampaignPictureDto> pictures) {
}
