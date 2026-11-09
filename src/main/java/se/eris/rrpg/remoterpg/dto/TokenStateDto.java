package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TokenState;

import java.util.UUID;

/** A campaign state a token is in; {@code turnsLeft} is null when it lasts until cleared. */
public record TokenStateDto(UUID stateId, Integer turnsLeft) {

    public static TokenStateDto from(TokenState s) {
        return new TokenStateDto(s.getStateId(), s.getTurnsLeft());
    }
}
