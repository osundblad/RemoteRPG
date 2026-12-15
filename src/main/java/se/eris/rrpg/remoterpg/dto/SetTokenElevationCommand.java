package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * How high a token is above the ground, in whole squares (below it when negative): by the GM, or by whoever may move
 * it.
 */
public record SetTokenElevationCommand(UUID tokenId, int elevation) {
}
