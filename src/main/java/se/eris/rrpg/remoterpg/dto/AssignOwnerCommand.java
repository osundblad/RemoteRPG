package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Sets which player controls a PC token; a null owner leaves it to the GM only. */
public record AssignOwnerCommand(UUID tokenId, UUID ownerParticipantId) {
}
