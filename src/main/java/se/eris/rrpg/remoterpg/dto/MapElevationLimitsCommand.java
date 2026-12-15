package se.eris.rrpg.remoterpg.dto;

/**
 * How far above and below the ground the PCs and NPCs on a map may go, in squares (0 to 999 each); one left out stays
 * as it is, so a change to one sent right after a change to the other does not undo it.
 *
 * @param highestAbove how far above the ground; null to keep it
 * @param deepestBelow how far below the ground; null to keep it
 */
public record MapElevationLimitsCommand(Integer highestAbove, Integer deepestBelow) {
}
