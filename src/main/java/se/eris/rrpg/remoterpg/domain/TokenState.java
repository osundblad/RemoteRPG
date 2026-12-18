package se.eris.rrpg.remoterpg.domain;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.NonNull;

import java.util.UUID;

/**
 * A campaign state a token is in; {@code turnsLeft} is null when it lasts until cleared. {@code turnOf} is the entry of
 * the map's fight on whose turns it counts down, rather than its own PC/NPC's; null for its own.
 */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class TokenState {

    private UUID stateId;

    private Integer turnsLeft;

    private UUID turnOf;

    public TokenState(UUID stateId, Integer turnsLeft) {
        this(stateId, turnsLeft, null);
    }

    /** A copy that shares nothing with this one. */
    public @NonNull TokenState copy() {
        return new TokenState(stateId, turnsLeft, turnOf);
    }
}
