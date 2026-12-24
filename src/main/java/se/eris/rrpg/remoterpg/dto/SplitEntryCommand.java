package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.List;
import java.util.UUID;

/**
 * GM: takes the tokens {@code tokenIds} out of the entry {@code entryId} of a map's fight into one of their own, with
 * the same value, right after it.
 */
public record SplitEntryCommand(@Nullable UUID entryId, List<UUID> tokenIds) implements EntryCommand {
}
