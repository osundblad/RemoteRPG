package se.eris.rrpg.remoterpg.service;

import java.util.UUID;

/**
 * Rolls or fights of a campaign's log were deleted or put back: everybody in it hears of it, and their clients ask for
 * the dice log and the past sessions again.
 */
public record LogsChanged(UUID sessionId) {
}
