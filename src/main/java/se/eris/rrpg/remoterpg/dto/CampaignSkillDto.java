package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.CampaignSkill;

import java.util.UUID;

/**
 * An entry of the campaign's list of skills: a skill, or with {@code group} the name of the group of the skills after
 * it. When the list is saved, an entry without an id is a new one.
 */
public record CampaignSkillDto(UUID id, String name, boolean group) {

    public static @NonNull CampaignSkillDto from(CampaignSkill s) {
        return new CampaignSkillDto(s.getId(), s.getName(), s.isGroup());
    }
}
