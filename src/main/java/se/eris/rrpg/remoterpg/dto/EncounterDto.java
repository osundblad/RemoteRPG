package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

/**
 * Something the party would meet on a route, as the GM alone is told of it before anybody moves.
 *
 * @param hexes   how many hexes of the route the party has gone when it meets it
 * @param what    what it is, as the table says; null when there is no table, or it could not be rolled
 * @param problem why the table could not be rolled; null when it was, or there is none
 */
public record EncounterDto(int hexes, @Nullable String what, @Nullable String problem) {
}
