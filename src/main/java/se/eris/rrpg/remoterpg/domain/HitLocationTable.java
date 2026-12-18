package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dto.HitLocationDto.Box;

import java.util.List;
import java.util.UUID;

/**
 * One of the campaign's hit location tables (humanoid, four-legged animal, ...): the ways its {@link HitLocation hit
 * locations} are rolled for (melee, ranged, ...), and where Total HP sits in its figure of a body. Each sheet uses one;
 * the first is the default.
 */
@Getter
@Setter
@NoArgsConstructor
public class HitLocationTable {

    private UUID id;

    private UUID sessionId;

    /** Unique in the campaign, ignoring case: files refer to the table by it. */
    private String name;

    /**
     * The ways a hit location is rolled for, at least one, each with its die; every location has a range of each, in
     * this order. The first is the one shown when there is no choosing.
     */
    private List<HitRoll> rolls;

    private int sortOrder;

    /** The box of Total HP in the figure of a body, in grid cells (in halves); null when it has none. */
    private @Nullable Box totalBox;

    /** The box of the button that rolls a hit location, in grid cells (in halves); null when it has none. */
    private @Nullable Box rollBox;

    public HitLocationTable(UUID sessionId, String name, List<HitRoll> rolls, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.rolls = rolls;
        this.sortOrder = sortOrder;
    }
}
