package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * A rectangle of a map, in board pixels, where new PCs, NPCs or objects are put. A map without one of its own uses a
 * default worked out from the board's size (in the client), so its columns are all null then.
 */
@Embeddable
@Getter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
public class PlacementArea {

    @Column
    private Integer x;

    @Column
    private Integer y;

    @Column
    private Integer width;

    @Column
    private Integer height;
}
