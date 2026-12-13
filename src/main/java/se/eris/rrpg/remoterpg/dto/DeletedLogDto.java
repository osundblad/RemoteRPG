package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;

/**
 * A past session's log the GM deleted: how many rolls and fights, and {@code deletedAt}, by which Undo puts them back
 * (for a while: then they are gone for good).
 */
public record DeletedLogDto(Instant deletedAt, int rolls, int fights) {
}
