package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Changes a token's name, color and picture. A null imageId removes the picture. The GM may edit any token; a player
 * may edit a token they own.
 */
public record UpdateTokenCommand(UUID tokenId, String label, String color, UUID imageId) {
}
