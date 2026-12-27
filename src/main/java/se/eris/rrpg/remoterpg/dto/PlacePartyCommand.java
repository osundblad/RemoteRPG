package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.List;

/**
 * The GM puts the party in a hex, which explores it and what is around it; no time passes. To take that back, {@code hex}
 * is where the party was before (null: nowhere yet) and {@code unexplore} the hexes it explored, which are hidden again;
 * nothing is explored then.
 */
public record PlacePartyCommand(@Nullable Integer hex, @Nullable List<Integer> unexplore) {
}
