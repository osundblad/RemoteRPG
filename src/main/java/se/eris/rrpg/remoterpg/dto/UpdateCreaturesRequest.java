package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * Changes to the campaign's creature library: the creatures to add (no id) or to change (by id), and the ids of those
 * to remove. The others stay as they are, so changes made meanwhile elsewhere (Save to library on the board) are kept.
 */
public record UpdateCreaturesRequest(List<CreatureDto> saved, List<UUID> removed) {
}
