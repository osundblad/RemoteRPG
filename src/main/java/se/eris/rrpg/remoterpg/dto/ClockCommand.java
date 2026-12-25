package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/** A command about one of the campaign's clocks. */
public interface ClockCommand {

    /** The clock's id; null when the client gave none. */
    @Nullable UUID clockId();
}
