package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Takes a site off a travel map. */
public record RemoveSiteCommand(UUID siteId) {
}
