package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;

import java.util.List;
import java.util.UUID;

/**
 * The campaign's whole list of stats, in order; stats left out are deleted, with their values on every sheet. A null
 * {@code statModifierStyle} leaves how modified stats are shown as it is, null {@code derivedValues} the values worked
 * out from the stats, and with them {@code tablesProjectId}, the generator project whose tables they may roll on
 * (null: none).
 */
public record UpdateCampaignStatsRequest(List<CampaignStatDto> stats, StatModifierStyle statModifierStyle,
                                         List<DerivedValue> derivedValues, UUID tablesProjectId) {

    public UpdateCampaignStatsRequest(List<CampaignStatDto> stats) {
        this(stats, null, null, null);
    }

    public UpdateCampaignStatsRequest(List<CampaignStatDto> stats, StatModifierStyle statModifierStyle) {
        this(stats, statModifierStyle, null, null);
    }

    public UpdateCampaignStatsRequest(List<CampaignStatDto> stats, StatModifierStyle statModifierStyle,
                                      List<DerivedValue> derivedValues) {
        this(stats, statModifierStyle, derivedValues, null);
    }
}
