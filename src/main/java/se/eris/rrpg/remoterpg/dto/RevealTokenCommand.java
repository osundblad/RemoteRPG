package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

public record RevealTokenCommand(UUID tokenId, boolean revealed) {
}
