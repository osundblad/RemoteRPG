package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * Puts a site of a travel map in another hex, or at another place in its own ({@code place}: see {@link TravelSiteDto}).
 * With {@code unhide} a move that hid it is taken back: it is hidden no longer, unless the players have explored the hex
 * or a GM has hidden or shown it since.
 */
public record MoveSiteCommand(UUID siteId, int hex, @Nullable Integer place, boolean unhide) {
}
