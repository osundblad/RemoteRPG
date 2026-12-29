package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.List;
import java.util.UUID;

/**
 * The GM puts a party (null: the first) in a hex, which explores it and what is around it unless the party is of NPCs; no
 * time passes. To take that back, {@code hex} is where the party was before (null: nowhere yet) and {@code unexplore} the
 * hexes it explored, which are hidden again; nothing is explored then.
 */
public record PlacePartyCommand(@Nullable Integer hex, @Nullable List<Integer> unexplore, @Nullable UUID partyId) {
}
