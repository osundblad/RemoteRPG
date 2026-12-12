package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import se.eris.rrpg.remoterpg.dto.CreatureForm;
import se.eris.rrpg.remoterpg.dto.SheetInput;

import java.util.UUID;

/**
 * An NPC in the campaign's creature library, which only the GM sees: a sheet as a sheet file gives it, or a form of a
 * table project that fills one in, and the look of its tokens. Tokens made from it get copies, which they keep when the
 * library changes.
 */
@Getter
@Setter
@NoArgsConstructor
public class CampaignCreature {

    private UUID id;

    private UUID sessionId;

    /** Unique in the campaign, ignoring case; it never ends in a number, since its tokens are numbered. */
    private String name;

    /** The sheet, its description included; never null (empty for one that rolls a form). */
    private SheetInput sheet;

    /** The form it rolls for each NPC added from it, in place of the sheet; null: the sheet. */
    private CreatureForm form;

    /** How many squares across its tokens are (see {@link TokenSize}). */
    private double size = TokenSize.DEFAULT;

    /** Its tokens' color, as {@code #rrggbb} or {@code #rrggbbaa}. */
    private String color;

    /** Its tokens' picture, one of the campaign's; null: none. */
    private UUID imageId;

    public CampaignCreature(UUID sessionId) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
    }
}
