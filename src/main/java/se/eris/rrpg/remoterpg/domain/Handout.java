package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * A picture and/or text the GM gives the players of a campaign (a letter, a map scrap, a portrait), on no map. The
 * players see nothing of it until the GM reveals it, and then only those it is for: every player, or the chosen ones.
 * They get the title, the picture and the player text (Markdown); the GM text is never sent to them.
 */
@Getter
@Setter
@NoArgsConstructor
public class Handout {

    private UUID id;

    private UUID sessionId;

    /** The title the players see, and the GM's name for it. */
    private String title = "";

    /** Markdown the players see once it is revealed to them. */
    private String playerText = "";

    /** Markdown for the GM only; never sent to players. */
    private String gmText = "";

    /** The picture, one of the campaign's; null for none. */
    private @Nullable UUID imageId;

    /** Whether the players it is for can see it yet. */
    private boolean revealed;

    /** Whether it is for every player, those who join later too; otherwise for {@link #players}. */
    private boolean toAll = true;

    /** The players it is for when it is not for every player, by participant id. */
    private List<UUID> players = new ArrayList<>();

    /** When it was last revealed or opened for the players; null when it never was. */
    private @Nullable Instant shownAt;

    /**
     * For a recap, which tells what happened in a past session: when that session started, to the microsecond as the
     * database keeps it. Null for an ordinary handout.
     */
    private Instant recapOf;

    /** For a recap: whether its text is posted in the campaign's Discord channel when it is first shown to everybody. */
    private boolean discordPost;

    private Instant createdAt;

    public Handout(UUID id, UUID sessionId, String title) {
        this.id = id;
        this.sessionId = sessionId;
        this.title = title;
        this.createdAt = Instant.now();
    }

    /**
     * Shown to the players at {@code when} (revealed or opened for them), kept to the microsecond as the database keeps
     * it: what the players are sent is then what a reload gives them, and their read marks compare the two.
     */
    public void markShown(Instant when) {
        this.shownAt = when.truncatedTo(ChronoUnit.MICROS);
    }

    /** Makes it a recap of the past session that started at {@code start}, or (null) an ordinary handout. */
    public void setRecapOf(@Nullable Instant start) {
        this.recapOf = start == null ? null : start.truncatedTo(ChronoUnit.MICROS);
    }

    /** Whether it is a recap of a past session. */
    public boolean isRecap() {
        return recapOf != null;
    }

    /** Whether the participant, a player, may read it now. */
    public boolean isFor(UUID participantId) {
        return revealed && (toAll || players.contains(participantId));
    }
}
