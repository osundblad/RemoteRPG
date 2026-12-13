package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * GM only: sets a handout's title, picture ({@code imageId}, null for none), player and GM Markdown, whether the
 * players can see it, and whom it is for: every player ({@code toAll}), or the {@code players} listed. For a recap,
 * {@code discordPost} is whether its text is posted in Discord when first shown to everybody; null leaves it as it is.
 */
public record UpdateHandoutCommand(UUID handoutId, String title, String playerText, String gmText, UUID imageId,
                                   boolean revealed, boolean toAll, List<UUID> players, Boolean discordPost) {

    /** A change that leaves whether a recap is posted in Discord as it is. */
    public UpdateHandoutCommand(UUID handoutId, String title, String playerText, String gmText, UUID imageId,
                                boolean revealed, boolean toAll, List<UUID> players) {
        this(handoutId, title, playerText, gmText, imageId, revealed, toAll, players, null);
    }
}
