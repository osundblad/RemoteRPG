package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;

import java.util.List;
import java.util.UUID;

/**
 * The campaign's whole list of stats, in order; stats left out are deleted, with their values on every sheet. A null
 * {@code statModifierStyle} leaves how modified stats are shown as it is, null {@code derivedValues} the values worked
 * out from the stats, and with them {@code tablesProjectIds}, the generator projects whose tables they may roll on,
 * in order: of tables with the same name the one of the project highest up counts (null: none). Null {@code fields}
 * leaves the campaign's sheet fields as they are; the derived values are checked against those it will have.
 */
public record UpdateCampaignStatsRequest(List<CampaignStatDto> stats, StatModifierStyle statModifierStyle,
                                         List<DerivedValue> derivedValues, List<UUID> tablesProjectIds,
                                         List<SheetField> fields) {

    /** Leaving the sheet fields as they are. */
    public UpdateCampaignStatsRequest(List<CampaignStatDto> stats, StatModifierStyle statModifierStyle,
                                      List<DerivedValue> derivedValues, List<UUID> tablesProjectIds) {
        this(stats, statModifierStyle, derivedValues, tablesProjectIds, null);
    }
}
