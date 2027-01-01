package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.List;
import java.util.UUID;

/** The GM moves PCs and NPCs, by their characters, to another party (null: the first) of a travel map. */
public record PartyMemberCommand(List<UUID> characterIds, @Nullable UUID partyId) {
}
