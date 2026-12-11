package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TokenType;

import java.util.UUID;

/**
 * {@code sheet} optionally gives the new character a sheet, e.g. from a sheet file. {@code size} is how many squares
 * across the token is (see TokenSize); null for 1.
 */
public record AddTokenCommand(TokenType type, String label, String description, double x, double y, String color,
                              UUID ownerParticipantId, UUID imageId, SheetInput sheet, Double size) {
}
