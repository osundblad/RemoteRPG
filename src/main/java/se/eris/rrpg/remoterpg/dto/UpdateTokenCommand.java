package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Changes a token's name, description, color and picture. A null imageId removes the picture. The GM may edit any
 * token; a player may edit a token they own, but the description is kept GM-only.
 */
public record UpdateTokenCommand(UUID tokenId, String label, String description, String color, UUID imageId) {
}
