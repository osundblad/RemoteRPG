package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * The campaign as its owner offers it to one of its game masters, who has not answered yet (see AccessControl.md). Only
 * the two of them get it.
 *
 * @param participantId who it is offered to
 * @param needsApproval for them only: whether they can accept it first once an admin has approved their account
 */
public record OwnerOffer(UUID participantId, boolean needsApproval) {
}
