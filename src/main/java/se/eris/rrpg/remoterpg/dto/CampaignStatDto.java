package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.CampaignStat;

import java.util.UUID;

/**
 * A stat from the campaign's list, e.g. Strength STR. {@code abbreviation} is its key in sheet files. When the list is
 * saved, a stat without an id is a new one.
 */
public record CampaignStatDto(UUID id, String name, String abbreviation) {

    public static @NonNull CampaignStatDto from(CampaignStat s) {
        return new CampaignStatDto(s.getId(), s.getName(), s.getAbbreviation());
    }
}
