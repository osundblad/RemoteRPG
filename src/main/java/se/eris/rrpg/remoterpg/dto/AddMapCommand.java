package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

/** {@code name} may be empty; the server then picks "Map N". With {@code travel}, it is a travel map. */
public record AddMapCommand(String name, @Nullable NewTravelMap travel) {

    /** An ordinary map. */
    public AddMapCommand(String name) {
        this(name, null);
    }
}
