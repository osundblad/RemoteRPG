package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * How much of a wall the players know, for the GM alone: the stretch of it from {@code from} to {@code to}, each a part
 * of its length from its start (0 to 1); a wall that bends may be there several times, once for each stretch known. A PC the GM drags finds its way round these, as its player's drag would.
 */
public record KnownWallDto(UUID id, double from, double to) {
}
