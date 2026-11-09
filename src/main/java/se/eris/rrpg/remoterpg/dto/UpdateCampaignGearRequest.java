package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/** The campaign's whole library of gear, in order; what is left out is deleted (sheets keep their copies). */
public record UpdateCampaignGearRequest(List<GearDto> gear) {
}
