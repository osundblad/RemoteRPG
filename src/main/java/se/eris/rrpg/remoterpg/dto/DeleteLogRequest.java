package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;

/** GM: deletes the log (rolls and fights) of the past session from {@code from} up to {@code to}. */
public record DeleteLogRequest(Instant from, Instant to) {
}
