package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * Rolls the initiative of the entries {@code entryIds} of a map's fight: a player their own PCs' that have none yet,
 * the GM any. With {@code rest} (GM) every entry of PCs/NPCs that has no value yet is rolled.
 */
public record RollInitiativeCommand(List<UUID> entryIds, Boolean rest) {

    public boolean rollsTheRest() {
        return Boolean.TRUE.equals(rest);
    }
}
