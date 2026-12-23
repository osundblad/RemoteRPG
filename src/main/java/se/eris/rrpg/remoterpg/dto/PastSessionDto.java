package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.UUID;

/**
 * A past session of a campaign, as the viewer sees it, in the Past sessions list: what happened from {@code from} up to
 * {@code to} belongs to it (ask for its log, or delete it, by these). {@code start} is what it is dated by: a planned
 * session's start, or else the first roll or fight. {@code planned} is whether it was planned, with its note in
 * {@code note} (null for none). {@code firstAt} and {@code lastAt} are when the first and last roll or fight the viewer
 * may see in it happened, null when there is none. {@code rolls} and {@code fights} count those. {@code recapId} is the
 * recap the viewer may read of it, null for none. {@code playersStart} is what the players have of when it was, which
 * what is made of it for them is dated by (a recap's title): the planned start, or else when the first thing all
 * players saw of it happened, null when they saw nothing of it; for a player, {@code start}.
 */
public record PastSessionDto(Instant from, Instant to, Instant start, boolean planned, String note, Instant firstAt,
                             Instant lastAt, int rolls, int fights, UUID recapId, Instant playersStart) {
}
