package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.List;
import java.util.UUID;

/**
 * The GM has PCs and NPCs of the campaign's other maps be in a party (null: the first) of a travel map too, as the same
 * characters: {@code tokenIds} are tokens of theirs there, which stay.
 */
public record BringToPartyCommand(@Nullable UUID partyId, List<UUID> tokenIds) {
}
