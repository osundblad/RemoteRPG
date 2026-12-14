package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * A clock as a change of how much of it is filled left it, with the Dice log line that tells of the change and how
 * many segments were filled before the first change on that line, for the caller's Undo to go back to. {@code line}
 * and {@code from} are null when nothing went in the log: the clock is hidden from the players, or nothing changed.
 */
public record ClockFilledDto(ClockDto clock, UUID line, Integer from) {
}
