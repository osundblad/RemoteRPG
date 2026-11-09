package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.CampaignState;

import java.util.UUID;

/**
 * A state from the campaign's list. {@code icon} names one of the built-in state icons; {@code hasDuration} tells
 * whether it can be set for a number of turns; {@code mayAct} whether a PC/NPC in it may act (missing: it may). When the
 * list is saved, a state without an id is a new one.
 */
public record CampaignStateDto(UUID id, String name, String icon, boolean hasDuration, Boolean mayAct) {

    public CampaignStateDto {
        mayAct = mayAct == null || mayAct;
    }

    public CampaignStateDto(UUID id, String name, String icon, boolean hasDuration) {
        this(id, name, icon, hasDuration, true);
    }

    public static CampaignStateDto from(CampaignState s) {
        return new CampaignStateDto(s.getId(), s.getName(), s.getIcon(), s.isHasDuration(), s.isMayAct());
    }
}
