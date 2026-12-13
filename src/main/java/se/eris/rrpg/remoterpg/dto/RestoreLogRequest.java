package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;

/** GM: puts back a past session's log deleted at {@code deletedAt} (see {@link DeletedLogDto}). */
public record RestoreLogRequest(Instant deletedAt) {
}
