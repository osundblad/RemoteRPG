package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * Changes to the campaign's creature library: the creatures to add (no id) or to change (by id), and the ids of those
 * to remove. The others stay as they are, so changes made meanwhile elsewhere (Save to library on the board) are kept.
 * {@code hitLocationTables} are the bodies the creatures saved hit on, copied from a table project's library: those
 * the campaign lacks are added to it in the same save (null: none).
 */
public record UpdateCreaturesRequest(List<CreatureDto> saved, List<UUID> removed,
                                     List<HitLocationTableDto> hitLocationTables) {

    /** Changes that copy no hit location table. */
    public UpdateCreaturesRequest(List<CreatureDto> saved, List<UUID> removed) {
        this(saved, removed, null);
    }
}
