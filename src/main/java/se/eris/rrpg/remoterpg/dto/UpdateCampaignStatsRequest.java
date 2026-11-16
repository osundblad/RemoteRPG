package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;

import java.util.List;
import java.util.UUID;

/**
 * The campaign's whole list of stats, in order; stats left out are deleted, with their values on every sheet. A null
 * {@code statModifierStyle} leaves how modified stats are shown as it is, null {@code derivedValues} the values worked
 * out from the stats, and with them {@code tablesProjectIds}, the generator projects whose tables they may roll on,
 * in order: of tables with the same name the one of the project highest up counts (null: none).
 */
public record UpdateCampaignStatsRequest(List<CampaignStatDto> stats, StatModifierStyle statModifierStyle,
                                         List<DerivedValue> derivedValues, List<UUID> tablesProjectIds) {
}
