package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/** GM: moves an entry of a map's fight to just before the entry {@code before}; null moves it to the end. */
public record MoveEntryCommand(@Nullable UUID entryId, UUID before) implements EntryCommand {
}
