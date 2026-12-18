package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.util.UUID;

/** A state a PC or NPC can be in (stunned, prone, ...), from the campaign's own list. */
@Getter
@Setter
@NoArgsConstructor
public class CampaignState {

    private UUID id;

    private UUID sessionId;

    private String name;

    /** One of {@link se.eris.rrpg.remoterpg.service.CampaignStates#ICONS}. */
    private String icon;

    /** Whether it can be set for a number of turns, counted down by New turn; otherwise it lasts until cleared. */
    private boolean hasDuration;

    /**
     * Whether a PC/NPC in it may act; on a map with turns and states, one in a state that keeps it from acting is
     * marked as having acted.
     */
    private boolean mayAct = true;

    /** When its turns count down; only states with a duration have any. */
    private CountsAt countsAt = CountsAt.NEW_ROUND;

    private int sortOrder;

    /** When a state set for a number of turns counts one down. */
    public enum CountsAt {
        /** At each new turn of the map, or new round of its fight. */
        NEW_ROUND,
        /** In a fight, as its PC/NPC's turn starts; out of one, at the new round. */
        TURN_START,
        /** In a fight, as its PC/NPC's turn ends; out of one, at the new round. */
        TURN_END
    }

    public CampaignState(UUID sessionId, String name, String icon, boolean hasDuration, boolean mayAct, int sortOrder) {
        this(sessionId, name, icon, hasDuration, mayAct, CountsAt.NEW_ROUND, sortOrder);
    }

    public CampaignState(UUID sessionId, String name, String icon, boolean hasDuration, boolean mayAct,
                         @Nullable CountsAt countsAt, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.icon = icon;
        this.hasDuration = hasDuration;
        this.mayAct = mayAct;
        this.countsAt = countsAt == null ? CountsAt.NEW_ROUND : countsAt;
        this.sortOrder = sortOrder;
    }
}
