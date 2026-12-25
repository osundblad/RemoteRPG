package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * An entry of a map's fight acts now: a held one (its player, or the GM), or any other (GM). Now, it interrupts whose
 * turn it is, who carries on after it; {@code after}, it acts once the turn under way is over.
 */
public record ActNowCommand(@Nullable UUID entryId, Boolean after) implements EntryCommand {

    public boolean isAfter() {
        return Boolean.TRUE.equals(after);
    }
}
