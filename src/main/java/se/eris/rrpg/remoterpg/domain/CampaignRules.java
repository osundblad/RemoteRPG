package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.With;

import java.util.List;
import java.util.UUID;

/**
 * The GM's options for the whole campaign, kept as JSON on it. An option that is missing (null, e.g. one added after
 * the campaign was saved) gets its default here, so none is ever null.
 *
 * @param playersMoveAnyPc     players may move every PC token, whoever owns it (default true)
 * @param playersAddTokens     players may add PC tokens, which become theirs (default true)
 * @param playersDraw          players may draw on the board and clear the players' drawings (default true)
 * @param doorThickness        how thick doors are drawn, in world pixels (default 16; below 1 is the default)
 * @param hitPointsEnabled     hit points are tracked, with hit locations when the campaign has any (default false)
 * @param totalHpUsed          PCs/NPCs have Total HP, besides any hit locations (default true)
 * @param hitLocationsUsed     PCs/NPCs have the hit locations; when not, they are kept for later (default true)
 * @param locationsReduceTotal damage to a hit location also comes off Total HP, and healing puts it back
 *                             (default false)
 * @param armorEnabled         with hit points, PCs/NPCs have armor points, per hit location when those are used
 *                             (default false)
 * @param trackExperience      PCs/NPCs collect experience in their skills (default false)
 * @param statModifierStyle    how sheets show stats with a temporary modifier (default {@link StatModifierStyle#CHEVRON})
 * @param derivedValues        values every sheet shows, worked out from its stats (default none)
 * @param tablesProjectId      the generator project whose tables the derived values may roll on (default none)
 */
@With
@JsonIgnoreProperties(ignoreUnknown = true)
public record CampaignRules(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                            Integer doorThickness, Boolean hitPointsEnabled, Boolean totalHpUsed,
                            Boolean hitLocationsUsed, Boolean locationsReduceTotal, Boolean armorEnabled,
                            Boolean trackExperience, StatModifierStyle statModifierStyle,
                            List<DerivedValue> derivedValues, UUID tablesProjectId) {

    public static final int DEFAULT_DOOR_THICKNESS = 16;

    public static final CampaignRules DEFAULT = new CampaignRules(null, null, null, null, null, null, null, null, null,
            null, null, null, null);

    public CampaignRules {
        playersMoveAnyPc = playersMoveAnyPc == null || playersMoveAnyPc;
        playersAddTokens = playersAddTokens == null || playersAddTokens;
        playersDraw = playersDraw == null || playersDraw;
        doorThickness = doorThickness == null || doorThickness < 1 ? DEFAULT_DOOR_THICKNESS : doorThickness;
        hitPointsEnabled = Boolean.TRUE.equals(hitPointsEnabled);
        totalHpUsed = totalHpUsed == null || totalHpUsed;
        hitLocationsUsed = hitLocationsUsed == null || hitLocationsUsed;
        locationsReduceTotal = Boolean.TRUE.equals(locationsReduceTotal);
        armorEnabled = Boolean.TRUE.equals(armorEnabled);
        trackExperience = Boolean.TRUE.equals(trackExperience);
        statModifierStyle = statModifierStyle == null ? StatModifierStyle.CHEVRON : statModifierStyle;
        derivedValues = derivedValues == null ? List.of() : List.copyOf(derivedValues);
    }

    /** Without derived values, as campaigns were before they had them. */
    public CampaignRules(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                         Integer doorThickness, Boolean hitPointsEnabled, Boolean totalHpUsed,
                         Boolean hitLocationsUsed, Boolean locationsReduceTotal, Boolean armorEnabled,
                         Boolean trackExperience, StatModifierStyle statModifierStyle) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, doorThickness, hitPointsEnabled, totalHpUsed,
                hitLocationsUsed, locationsReduceTotal, armorEnabled, trackExperience, statModifierStyle, null, null);
    }

    /** Without a tables project for the derived values. */
    public CampaignRules(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                         Integer doorThickness, Boolean hitPointsEnabled, Boolean totalHpUsed,
                         Boolean hitLocationsUsed, Boolean locationsReduceTotal, Boolean armorEnabled,
                         Boolean trackExperience, StatModifierStyle statModifierStyle,
                         List<DerivedValue> derivedValues) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, doorThickness, hitPointsEnabled, totalHpUsed,
                hitLocationsUsed, locationsReduceTotal, armorEnabled, trackExperience, statModifierStyle,
                derivedValues, null);
    }
}
