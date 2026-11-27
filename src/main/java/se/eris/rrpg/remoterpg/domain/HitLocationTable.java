package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import se.eris.rrpg.remoterpg.dto.HitLocationDto.Box;

import java.util.UUID;

/**
 * One of the campaign's hit location tables (humanoid, four-legged animal, ...): the die its {@link HitLocation hit
 * locations} are rolled with, and where Total HP sits in its figure of a body. Each sheet uses one; the first is the
 * default.
 */
@Getter
@Setter
@NoArgsConstructor
public class HitLocationTable {

    private UUID id;

    private UUID sessionId;

    /** Unique in the campaign, ignoring case: files refer to the table by it. */
    private String name;

    /** The number of sides of the die its hit locations are rolled with. */
    private int die;

    private int sortOrder;

    /** The box of Total HP in the figure of a body, in grid cells (in halves); null when it has none. */
    private Box totalBox;

    /** The box of the button that rolls a hit location, in grid cells (in halves); null when it has none. */
    private Box rollBox;

    public HitLocationTable(UUID sessionId, String name, int die, int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.name = name;
        this.die = die;
        this.sortOrder = sortOrder;
    }
}
