package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/** A state a PC or NPC can be in (stunned, prone, ...), from the campaign's own list. */
@Entity
@Table(name = "campaign_state")
@Getter
@Setter
@NoArgsConstructor
public class CampaignState extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private String name;

    /** One of {@link se.eris.rrpg.remoterpg.service.CampaignStates#ICONS}. */
    @Column(nullable = false)
    private String icon;

    /** Whether it can be set for a number of turns, counted down by New turn; otherwise it lasts until cleared. */
    @Column(nullable = false)
    private boolean hasDuration;

    /**
     * Whether a PC/NPC in it may act; on a map with turns and states, one in a state that keeps it from acting is
     * marked as having acted.
     */
    @Column(nullable = false)
    private boolean mayAct = true;

    @Column(nullable = false)
    private int sortOrder;

    public CampaignState(UUID sessionId, String name, String icon, boolean hasDuration, boolean mayAct, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.icon = icon;
        this.hasDuration = hasDuration;
        this.mayAct = mayAct;
        this.sortOrder = sortOrder;
    }
}
