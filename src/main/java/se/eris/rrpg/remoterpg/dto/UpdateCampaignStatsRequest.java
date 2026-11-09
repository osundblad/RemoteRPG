package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.StatModifierStyle;

import java.util.List;

/**
 * The campaign's whole list of stats, in order; stats left out are deleted, with their values on every sheet. A null
 * {@code statModifierStyle} leaves how modified stats are shown as it is.
 */
public record UpdateCampaignStatsRequest(List<CampaignStatDto> stats, StatModifierStyle statModifierStyle) {

    public UpdateCampaignStatsRequest(List<CampaignStatDto> stats) {
        this(stats, null);
    }
}
