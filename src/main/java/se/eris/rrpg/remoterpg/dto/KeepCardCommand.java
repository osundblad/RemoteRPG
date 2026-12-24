package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/** An entry keeps its card for the next round rather than drawing one ({@code keep}), or no longer does. */
public record KeepCardCommand(@Nullable UUID entryId, Boolean keep) implements EntryCommand {

    public boolean isKeep() {
        return Boolean.TRUE.equals(keep);
    }
}
