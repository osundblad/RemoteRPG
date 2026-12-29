package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/** The GM moves a PC, by its character, to another party (null: the first) of a travel map. */
public record PartyMemberCommand(UUID characterId, @Nullable UUID partyId) {
}
