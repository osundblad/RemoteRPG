package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.Handout;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A handout. Players get it {@link #redacted()}: without the GM text and without whom else it is for.
 * {@code shownAt} is when it was last revealed or opened for the players, null when it never was. {@code recapOf} is,
 * for a recap of a past session, when that session started (for players by what they saw of it, see
 * {@link #redacted}); null for an ordinary handout. {@code discordPost} is, for a
 * recap, whether its text is posted in the campaign's Discord channel when first shown to everybody (the GM's).
 */
public record HandoutDto(UUID id, String title, String playerText, String gmText, UUID imageId, boolean revealed,
                         boolean toAll, List<UUID> players, Instant shownAt, Instant recapOf, boolean discordPost) {

    public static @NonNull HandoutDto from(Handout h) {
        return new HandoutDto(h.getId(), h.getTitle(), h.getPlayerText(), h.getGmText(), h.getImageId(),
                h.isRevealed(), h.isToAll(), List.copyOf(h.getPlayers()), h.getShownAt(), h.getRecapOf(),
                h.isDiscordPost());
    }

    /**
     * The same handout as a player gets it: without the GM text, whom it is for, and whether it is posted, and for a
     * recap with {@code playersRecapOf} for when its session was, by what the players saw of it (see {@code
     * PastSessions.RecapDates}): the GM's start of a session they saw nothing of is not theirs to know.
     */
    public @NonNull HandoutDto redacted(@Nullable Instant playersRecapOf) {
        return new HandoutDto(id, title, playerText, null, imageId, revealed, toAll, null, shownAt,
                recapOf == null ? null : playersRecapOf, false);
    }
}
