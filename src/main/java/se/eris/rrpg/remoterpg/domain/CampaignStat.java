package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/** A stat PCs and NPCs have (Strength STR, ...), from the campaign's own list; sheets refer to it by id. */
@Entity
@Table(name = "campaign_stat")
@Getter
@Setter
@NoArgsConstructor
public class CampaignStat extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private String name;

    /** Unique in the campaign, ignoring case; the key of the stat in sheet files. */
    @Column(nullable = false)
    private String abbreviation;

    @Column(nullable = false)
    private int sortOrder;

    public CampaignStat(UUID sessionId, String name, String abbreviation, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.abbreviation = abbreviation;
        this.sortOrder = sortOrder;
    }
}
