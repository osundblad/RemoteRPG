package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.CampaignCreature;

import java.util.UUID;

/**
 * An NPC of the campaign's creature library: its name, its {@code form} (a sheet file in the generator's form syntax,
 * filled in anew for each NPC added from it), its {@code description} (null: each NPC has the one its form gives), and
 * its tokens' {@code size} in squares (null: 1), {@code color} and picture ({@code imageId}, null: none).
 * {@code source} is the table project's form it was copied from, null for none. {@code id} is null for a new one.
 */
public record CreatureDto(UUID id, String name, String form, String description, Double size, String color,
                          UUID imageId, CreatureSource source) {

    public static @NonNull CreatureDto from(CampaignCreature creature) {
        return new CreatureDto(creature.getId(), creature.getName(), creature.getForm(), creature.getDescription(),
                creature.getSize(), creature.getColor(), creature.getImageId(), creature.getSource());
    }
}
