package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Sets how much of one of the campaign's resources a token's character has ({@code value}), or adds to it
 * ({@code add}, below 0 to spend): exactly one of the two. {@code undo} is the Dice log line of the caller's change
 * that this takes back, which is struck through rather than a new line added (null for a change of its own).
 */
public record SetResourceRequest(UUID resourceId, Integer value, Integer add, UUID undo) {
}
