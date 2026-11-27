package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import se.eris.rrpg.remoterpg.dto.HitLocationDto.Box;

import java.util.UUID;

/** A hit location of one of the campaign's tables (head, chest, ...) and the rolls of the table's die that hit it. */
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

    /** The lowest and highest roll that hits this location, both included. */
    private int rollFrom;

    private int rollTo;

    private int sortOrder;

    /** Its box in the table's figure of a body, in grid cells (in halves); null when it has none. */
    private Box box;

    public HitLocation(UUID sessionId, UUID tableId, int number, String name, int rollFrom, int rollTo,
                       int sortOrder) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.tableId = tableId;
        this.number = number;
        this.name = name;
        this.rollFrom = rollFrom;
        this.rollTo = rollTo;
        this.sortOrder = sortOrder;
    }
}
