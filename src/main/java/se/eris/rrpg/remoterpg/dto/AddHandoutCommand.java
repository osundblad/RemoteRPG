package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.UUID;

/**
 * GM only: makes a new handout, hidden from the players. The client makes the id, to open its editor at once.
 * {@code recapOf} makes it a recap of the past session that started then; null (or missing) for an ordinary handout.
 * {@code discordPost}: a recap's text is posted in the campaign's Discord channel when it is first shown to everybody;
 * missing (as an ordinary handout is sent) reads as false.
 */
public record AddHandoutCommand(UUID id, String title, Instant recapOf, Boolean discordPost) {
    public AddHandoutCommand {
        discordPost = Boolean.TRUE.equals(discordPost);
    }


    /** An ordinary handout, no recap. */
    public AddHandoutCommand(UUID id, String title) {
        this(id, title, null, false);
    }
}
