package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Light;

import java.util.UUID;

/** The light a token carries, null for none: by the GM, or by whoever may move it. */
public record SetTokenLightCommand(UUID tokenId, Light light) {
}
