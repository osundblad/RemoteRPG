package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * GM: takes the tokens {@code tokenIds} out of the entry {@code entryId} of a map's fight into one of their own, with
 * the same value, right after it.
 */
public record SplitEntryCommand(UUID entryId, List<UUID> tokenIds) {
}
