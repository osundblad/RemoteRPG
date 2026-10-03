package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.util.UUID;

public record TokenDto(UUID id, TokenType type, String label, double x, double y, String color,
                       UUID ownerParticipantId, UUID imageId, int visionRadius) {

    public static TokenDto from(Token t) {
        return new TokenDto(t.getId(), t.getType(), t.getLabel(), t.getX(), t.getY(), t.getColor(),
                t.getOwnerParticipantId(), t.getImageId(), t.getVisionRadius());
    }
}
