package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * What became of pictures asked to be deleted at once: those now gone ({@code deleted}, also those gone already), and
 * those kept ({@code kept}) because something of the campaign shows them by now, or they are textures that come with
 * the app.
 */
public record ImagesDeleted(List<UUID> deleted, List<UUID> kept) {
}
