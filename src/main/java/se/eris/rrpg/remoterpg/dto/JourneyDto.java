package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * A journey of the party over a travel map, as its GM follows it.
 *
 * @param id      asks for the next hex, halts it, and takes it back once it is over (the id of its line in the Dice log
 *                too)
 * @param hexes   how many hexes the party has gone
 * @param of      how many the route has
 * @param minutes how long they took
 * @param over    whether the party has arrived, or halted: then the in-game time has moved on
 * @param to      when that is, in seconds from Day 1 at 00:00; null while the journey goes on, or the campaign does not
 *                keep its time
 */
public record JourneyDto(UUID id, int hexes, int of, int minutes, boolean over, @Nullable Long to) {
}
