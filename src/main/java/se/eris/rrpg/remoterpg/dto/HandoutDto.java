package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Handout;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A handout. Players get it {@link #redacted()}: without the GM text and without whom else it is for.
 * {@code shownAt} is when it was last revealed or opened for the players, null when it never was.
 */
public record HandoutDto(UUID id, String title, String playerText, String gmText, UUID imageId, boolean revealed,
                         boolean toAll, List<UUID> players, Instant shownAt) {

    public static HandoutDto from(Handout h) {
        return new HandoutDto(h.getId(), h.getTitle(), h.getPlayerText(), h.getGmText(), h.getImageId(),
                h.isRevealed(), h.isToAll(), List.copyOf(h.getPlayers()), h.getShownAt());
    }

    /** The same handout as a player gets it: without the GM text and the list of whom it is for. */
    public HandoutDto redacted() {
        return new HandoutDto(id, title, playerText, null, imageId, revealed, toAll, null, shownAt);
    }
}
