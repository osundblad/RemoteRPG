package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * Types the initiative {@code value} of an entry of a map's fight: the GM any entry's at any time (null takes it away),
 * a player that of their own PCs while the values are gathered, when it has none yet.
 */
public record SetInitiativeCommand(@Nullable UUID entryId, Integer value) implements EntryCommand {
}
