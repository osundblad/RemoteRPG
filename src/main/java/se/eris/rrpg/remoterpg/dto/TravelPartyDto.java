package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * The party on a travel map: the number of its hex (null until the GM has placed it), what it is called there, and its
 * picture (null for the ordinary sign).
 */
public record TravelPartyDto(@Nullable Integer hex, String name, @Nullable UUID imageId) {
}
