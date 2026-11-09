package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Marks a PC or NPC as having acted in the current turn, or not. */
public record SetActedCommand(UUID tokenId, boolean acted) {
}
