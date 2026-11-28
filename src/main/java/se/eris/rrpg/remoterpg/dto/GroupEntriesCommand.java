package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/** GM: puts the tokens of the entries {@code entryIds} of a map's fight in the first of them, with its value. */
public record GroupEntriesCommand(List<UUID> entryIds) {
}
