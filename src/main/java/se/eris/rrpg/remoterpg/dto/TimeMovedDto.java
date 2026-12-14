package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * The in-game time moved: from when to when, in seconds from Day 1 at 00:00, and the {@code undoId} that takes it back
 * (the id of its line in the Dice log too).
 */
public record TimeMovedDto(UUID undoId, long from, long to) {
}
