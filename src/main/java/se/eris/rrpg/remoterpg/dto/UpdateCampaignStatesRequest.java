package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/** The campaign's whole list of states, in order; states left out are deleted, also from the tokens in them. */
public record UpdateCampaignStatesRequest(List<CampaignStateDto> states) {
}
