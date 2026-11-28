package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** An entry keeps its card for the next round rather than drawing one ({@code keep}), or no longer does. */
public record KeepCardCommand(UUID entryId, Boolean keep) {

    public boolean isKeep() {
        return Boolean.TRUE.equals(keep);
    }
}
