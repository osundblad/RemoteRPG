package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.util.UUID;

/**
 * A light a token carried that burnt out as the in-game time moved on ("Light went out: Vasana"): the token, its map,
 * its name and the player who controls it, whose PC it is to light a new one. Its type is never sent: it tells the
 * players' filter that an NPC's light is the GM's business.
 */
public record LightOutDto(UUID tokenId, UUID mapId, String label, UUID ownerParticipantId,
                          @JsonIgnore TokenType type) {

    public static @NonNull LightOutDto of(Token token) {
        return new LightOutDto(token.getId(), token.getMapId(), token.getLabel(), token.getOwnerParticipantId(),
                token.getType());
    }
}
