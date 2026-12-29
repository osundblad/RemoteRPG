package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * How many seconds a party (null: the first) of a travel map is behind the in-game time from now on: none once it has
 * waited for it, or as many as before when that is taken back.
 */
public record PartyTimeCommand(@Nullable UUID partyId, long behind) {
}
