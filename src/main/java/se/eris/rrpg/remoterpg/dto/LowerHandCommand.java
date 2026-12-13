package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Lowers the hand of the participant, or (GM, null) every hand. */
public record LowerHandCommand(UUID participantId) {
}
