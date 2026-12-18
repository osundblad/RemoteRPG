package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.util.UUID;

/**
 * A state set for a number of turns that ran out on a token ("Stunned is over: Orc 2"): the token and the campaign
 * state. The token's type, whether it is revealed, where it is and its size are never sent: they tell the players'
 * filter whether the players may know of it.
 */
public record StateEndedDto(UUID tokenId, UUID stateId, @JsonIgnore TokenType type, @JsonIgnore boolean revealed,
                            @JsonIgnore double x, @JsonIgnore double y, @JsonIgnore double size) {

    public static @NonNull StateEndedDto of(Token token, UUID stateId) {
        return new StateEndedDto(token.getId(), stateId, token.getType(), token.isRevealed(), token.getX(),
                token.getY(), token.getSize());
    }
}
