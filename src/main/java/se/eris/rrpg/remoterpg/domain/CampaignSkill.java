package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/**
 * An entry of the campaign's list of skills: a skill every sheet file lists, or (with {@code group}) the name of a
 * group heading the skills after it.
 */
@Getter
@Setter
@NoArgsConstructor
public class CampaignSkill {

    private UUID id;

    private UUID sessionId;

    private String name;

    private boolean group;

    private int sortOrder;

    public CampaignSkill(UUID sessionId, String name, boolean group, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.group = group;
        this.sortOrder = sortOrder;
    }
}
