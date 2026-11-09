package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Sets the temporary modifier of one of a character's stats, by the stat's id; 0 takes it away. */
public record SetStatModifierRequest(UUID statId, Integer modifier) {
}
