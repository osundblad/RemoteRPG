package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** The GM hides a party of NPCs from the players, or stops hiding it. */
public record HidePartyCommand(UUID partyId, boolean hidden) {
}
