package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * A command about one entry of a map's fight: to end its turn (Next: null for whoever's turn it is, else only if it is
 * this entry's), hold it, or take it out of the fight.
 */
public record CombatEntryCommand(@Nullable UUID entryId) implements EntryCommand {
}
