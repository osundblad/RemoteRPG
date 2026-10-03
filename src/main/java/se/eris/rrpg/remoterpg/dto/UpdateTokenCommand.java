package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** GM only: changes a token's name, description and picture. A null imageId removes the picture. */
public record UpdateTokenCommand(UUID tokenId, String label, String description, UUID imageId) {
}
