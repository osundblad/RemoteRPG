package se.eris.rrpg.remoterpg.domain;

import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * A rectangle of a map, in board pixels, where new PCs, NPCs or objects are put. A map without one of its own uses a
 * default worked out from the board's size (in the client), so its columns are all null then.
 */
@Getter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
public class PlacementArea {

    private Integer x;

    private Integer y;

    private Integer width;

    private Integer height;
}
