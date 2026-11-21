package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/** A stat PCs and NPCs have (Strength STR, ...), from the campaign's own list; sheets refer to it by id. */
@Getter
@Setter
@NoArgsConstructor
public class CampaignStat {

    private UUID id;

    private UUID sessionId;

    private String name;

    /** Unique in the campaign, ignoring case; the key of the stat in sheet files. */
    private String abbreviation;

    private int sortOrder;

    public CampaignStat(UUID sessionId, String name, String abbreviation, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.abbreviation = abbreviation;
        this.sortOrder = sortOrder;
    }
}
