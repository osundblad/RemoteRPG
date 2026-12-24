package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/** A command about one entry of a map's fight. */
public interface EntryCommand {

    /** The entry's id; null when the client gave none. */
    @Nullable UUID entryId();
}
