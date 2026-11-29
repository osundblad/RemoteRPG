package se.eris.rrpg.remoterpg.dto;

import tools.jackson.databind.JsonNode;

import java.util.UUID;

/**
 * A map's background design, as the background generator made it: the design itself (JSON of the page's own, which the
 * page checks as it reads it) and the picture last made from it, when that is known.
 */
public record BackgroundDesignDto(UUID imageId, JsonNode design) {
}
