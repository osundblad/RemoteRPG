package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** The GM takes a party off a travel map; its PCs join the first one. */
public record RemovePartyCommand(UUID partyId) {
}
