package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TokenType;

import java.util.UUID;

public record AddTokenCommand(TokenType type, String label, double x, double y, String color,
                              UUID ownerParticipantId, UUID imageId) {
}
