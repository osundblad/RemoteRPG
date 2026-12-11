package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * GM only: sets a handout's title, picture ({@code imageId}, null for none), player and GM Markdown, whether the
 * players can see it, and whom it is for: every player ({@code toAll}), or the {@code players} listed.
 */
public record UpdateHandoutCommand(UUID handoutId, String title, String playerText, String gmText, UUID imageId,
                                   boolean revealed, boolean toAll, List<UUID> players) {
}
