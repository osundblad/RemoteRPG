package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Sets how many segments of a clock are filled ({@code value}), or adds to it ({@code add}, below 0 to empty some):
 * exactly one of the two. {@code undo} is the Dice log line of the caller's change that this takes back, which is
 * struck through rather than a new line added (null for a change of its own).
 */
public record FillClockRequest(Integer value, Integer add, UUID undo) {
}
