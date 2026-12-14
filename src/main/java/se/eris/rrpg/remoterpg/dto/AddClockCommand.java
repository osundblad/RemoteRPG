package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;
import se.eris.rrpg.remoterpg.domain.ClockKind;

/**
 * GM only: makes a new clock, empty, shown to the players or not, and not on the board. The client makes the id.
 * A missing kind is a danger.
 */
public record AddClockCommand(UUID id, String name, int segments, ClockKind kind, boolean shown) {
}
