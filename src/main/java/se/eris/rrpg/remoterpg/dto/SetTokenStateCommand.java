package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Puts a PC or NPC in one of the campaign's states, or takes it out of it. {@code turns} is how many turns it lasts,
 * or null for until cleared; only states that can last turns take one. {@code turnOf}, an entry of the map's fight,
 * counts those turns down on that entry's turns rather than its own (null: its own).
 */
public record SetTokenStateCommand(UUID tokenId, UUID stateId, boolean on, Integer turns, UUID turnOf) {

    public SetTokenStateCommand(UUID tokenId, UUID stateId, boolean on, Integer turns) {
        this(tokenId, stateId, on, turns, null);
    }
}
