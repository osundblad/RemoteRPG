package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.TokenState;

import java.util.UUID;

/**
 * A campaign state a token is in; {@code turnsLeft} is null when it lasts until cleared, and {@code turnOf} names the
 * entry of the map's fight on whose turns it counts down (null for its own PC/NPC's).
 */
public record TokenStateDto(UUID stateId, Integer turnsLeft, UUID turnOf) {

    public TokenStateDto(UUID stateId, Integer turnsLeft) {
        this(stateId, turnsLeft, null);
    }

    public static @NonNull TokenStateDto from(TokenState s) {
        return new TokenStateDto(s.getStateId(), s.getTurnsLeft(), s.getTurnOf());
    }
}
