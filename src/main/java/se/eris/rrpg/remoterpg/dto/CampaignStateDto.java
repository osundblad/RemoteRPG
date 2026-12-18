package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.CampaignState;

import java.util.UUID;

/**
 * A state from the campaign's list. {@code icon} names one of the built-in state icons; {@code hasDuration} tells
 * whether it can be set for a number of turns, and {@code countsAt} when those count down (missing: at the new round;
 * a state without a duration has none); {@code mayAct} whether a PC/NPC in it may act (missing: it may). When the list
 * is saved, a state without an id is a new one.
 */
public record CampaignStateDto(UUID id, String name, String icon, boolean hasDuration, Boolean mayAct,
                               CampaignState.CountsAt countsAt) {

    public CampaignStateDto {
        mayAct = mayAct == null || mayAct;
        countsAt = countsAt == null || !hasDuration ? CampaignState.CountsAt.NEW_ROUND : countsAt;
    }

    public CampaignStateDto(UUID id, String name, String icon, boolean hasDuration, Boolean mayAct) {
        this(id, name, icon, hasDuration, mayAct, null);
    }

    public static @NonNull CampaignStateDto from(CampaignState s) {
        return new CampaignStateDto(s.getId(), s.getName(), s.getIcon(), s.isHasDuration(), s.isMayAct(),
                s.getCountsAt());
    }
}
