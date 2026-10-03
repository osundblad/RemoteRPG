package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

public record SetVisionCommand(UUID tokenId, int visionRadius) {
}
