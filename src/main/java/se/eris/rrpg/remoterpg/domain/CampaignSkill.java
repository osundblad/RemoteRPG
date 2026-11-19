package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/**
 * An entry of the campaign's list of skills: a skill every sheet file lists, or (with {@code group}) the name of a
 * group heading the skills after it.
 */
@Entity
@Table(name = "campaign_skill")
@Getter
@Setter
@NoArgsConstructor
public class CampaignSkill extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private String name;

    @Column(name = "is_group", nullable = false)
    private boolean group;

    @Column(nullable = false)
    private int sortOrder;

    public CampaignSkill(UUID sessionId, String name, boolean group, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.group = group;
        this.sortOrder = sortOrder;
    }
}
