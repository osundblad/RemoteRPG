package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/** What the party is called on a travel map, and its picture there (null for the ordinary sign). */
public record PartyLookCommand(String name, @Nullable UUID imageId) {
}
