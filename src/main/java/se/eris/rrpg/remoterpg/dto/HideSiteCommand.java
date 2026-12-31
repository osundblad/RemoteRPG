package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** The GM hides a site from the players, or stops hiding it. */
public record HideSiteCommand(UUID siteId, boolean hidden) {
}
