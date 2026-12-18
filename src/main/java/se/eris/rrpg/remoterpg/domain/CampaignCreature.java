package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dto.CreatureSource;

import java.util.UUID;

/**
 * An NPC in the campaign's creature library, which only the GM sees: a form text that each NPC added from it fills in
 * anew, and the look of its tokens. Tokens made from it get what the form filled in, which they keep when the library
 * changes.
 */
@Getter
@Setter
@NoArgsConstructor
public class CampaignCreature {

    private UUID id;

    private UUID sessionId;

    /** Unique in the campaign, ignoring case; it never ends in a number, since its tokens are numbered. */
    private String name;

    /**
     * A sheet file in the random-table generator's form syntax: {@code ${3T6}} and {@code $[table]} roll for each NPC
     * (on the campaign's linked table projects), so one without tags gives the same NPC each time. Never null.
     */
    private String form = "";

    /** The description of the NPCs added from it; null: the one each filled-in form gives. */
    private @Nullable String description;

    /** How many squares across its tokens are (see {@link TokenSize}). */
    private double size = TokenSize.DEFAULT;

    /** Its tokens' color, as {@code #rrggbb} or {@code #rrggbbaa}. */
    private String color;

    /** Its tokens' picture, one of the campaign's; null: none. */
    private @Nullable UUID imageId;

    /** The table project's form it was copied from, for showing only; null: none. */
    private @Nullable CreatureSource source;

    public CampaignCreature(UUID sessionId) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
    }
}
