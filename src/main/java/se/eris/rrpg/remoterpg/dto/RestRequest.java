package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * The GM gives the PCs on a map one of the campaign's rests, by its name; on a travel map those of a party (null: the
 * first).
 */
public record RestRequest(String rest, UUID mapId, @Nullable UUID partyId) {
}
