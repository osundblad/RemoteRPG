package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * The entry whose turn it is ({@code entryId}) waits: it swaps its value, or card, with {@code with}, an entry still
 * to act after it, which then has the turn.
 */
public record SwapEntriesCommand(UUID entryId, UUID with) {
}
