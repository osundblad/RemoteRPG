package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * A game master takes away the area template another placed: whose it is, and whether the players saw it (so they
 * hear that it went). {@code shown} missing is false.
 */
public record TemplateClearCommand(UUID participantId, Boolean shown) {

    /** Whether the players saw the template. */
    public boolean isShown() {
        return Boolean.TRUE.equals(shown);
    }
}
