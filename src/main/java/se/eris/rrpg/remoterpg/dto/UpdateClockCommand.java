package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;
import se.eris.rrpg.remoterpg.domain.ClockKind;

/**
 * GM only: changes a clock. What is null stays as it is: its name, how many segments it has (fewer than are filled
 * empties those past the end), its kind, whether the players see it, whether it is on the board, and whether the
 * players may fill it.
 */
public record UpdateClockCommand(@Nullable UUID clockId, String name, Integer segments, ClockKind kind, Boolean shown,
                                 Boolean pinned, Boolean playersFill) implements ClockCommand {
}
