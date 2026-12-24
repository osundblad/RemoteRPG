package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dto.HitLocationDto.Box;

import java.util.List;
import java.util.UUID;

/**
 * A hit location of one of the campaign's tables (head, chest, ...) and, for each of the table's {@link HitRoll hit
 * rolls}, the rolls of its die that hit it.
 */
@Getter
@Setter
@NoArgsConstructor
public class HitLocation {

    private UUID id;

    private UUID sessionId;

    /** The {@link HitLocationTable} it is in. */
    private UUID tableId;

    /** Unique in the table and never changed: files refer to the location by it, so it may be renamed and moved. */
    private int number;

    private String name;

    /**
     * The range of each of the table's hit rolls that hits this location, in the table's order; null where that roll
     * never hits it.
     */
    private List<@Nullable RollRange> rolls;

    private int sortOrder;

    /** Its box in the table's figure of a body, in grid cells (in halves); null when it has none. */
    private @Nullable Box box;

    public HitLocation(UUID sessionId, UUID tableId, int number, String name, List<@Nullable RollRange> rolls,
                       int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.tableId = tableId;
        this.number = number;
        this.name = name;
        this.rolls = rolls;
        this.sortOrder = sortOrder;
    }
}
