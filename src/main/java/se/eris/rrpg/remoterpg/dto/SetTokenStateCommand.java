package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Puts a PC or NPC in one of the campaign's states, or takes it out of it. {@code turns} is how many turns it lasts,
 * or null for until cleared; only states that can last turns take one.
 */
public record SetTokenStateCommand(UUID tokenId, UUID stateId, boolean on, Integer turns) {
}
