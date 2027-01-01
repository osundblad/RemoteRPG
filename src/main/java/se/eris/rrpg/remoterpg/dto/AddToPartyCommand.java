package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * The GM adds a new PC or NPC to a party (null: the first) of a travel map. It stands nowhere on that map, so where
 * {@code token} puts it does not count.
 */
public record AddToPartyCommand(@Nullable UUID partyId, AddTokenCommand token) {
}
