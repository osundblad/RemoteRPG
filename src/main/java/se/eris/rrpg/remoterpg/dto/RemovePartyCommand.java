package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * The GM takes a party off a travel map. Who is in one of the players' joins the first one; the NPCs in one of NPCs go
 * with it, kept under {@code undoId} (null: not kept) as by {@link RemoveTokenCommand}.
 */
public record RemovePartyCommand(UUID partyId, @Nullable UUID undoId) {
}
