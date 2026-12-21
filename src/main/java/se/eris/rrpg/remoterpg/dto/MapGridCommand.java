package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.GridShape;

import java.util.List;
import java.util.UUID;

/**
 * The shape of a map's grid, squares or hexes. Without {@code restore} the PCs and NPCs on the map move into the new
 * grid as its placement puts them; with it (the GM's Undo of such a change), those tokens go back exactly where they
 * were and none other moves.
 *
 * @param gridShape the new shape
 * @param restore   where tokens go back to; null to move them into the grid
 */
public record MapGridCommand(GridShape gridShape, List<TokenPlace> restore) {

    /** Where a token's center goes back to, in board pixels. */
    public record TokenPlace(UUID tokenId, double x, double y) {
    }
}
