package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * The campaign's whole list of skills and groups, in order, and whether PCs/NPCs collect experience in their skills
 * (missing: unchanged).
 */
public record UpdateCampaignSkillsRequest(List<CampaignSkillDto> skills, Boolean trackExperience) {

    public UpdateCampaignSkillsRequest(List<CampaignSkillDto> skills) {
        this(skills, null);
    }
}
