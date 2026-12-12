package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.CampaignCreature;

import java.util.UUID;

/**
 * An NPC of the campaign's creature library: its name, its sheet as a sheet file gives it (the description included),
 * and its tokens' {@code size} in squares (null: 1), {@code color} and picture ({@code imageId}, null: none).
 * {@code form} is the form of a table project it rolls for each NPC added from it, in place of the sheet (which is
 * then usually empty); null: the sheet. {@code id} is null for a new one.
 */
public record CreatureDto(UUID id, String name, SheetInput sheet, Double size, String color, UUID imageId,
                          CreatureForm form) {

    public static CreatureDto from(CampaignCreature creature) {
        return new CreatureDto(creature.getId(), creature.getName(), creature.getSheet(), creature.getSize(),
                creature.getColor(), creature.getImageId(), creature.getForm());
    }
}
