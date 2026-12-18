package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * A character's sheet, for the GM and the player controlling the PC: stat values by stat id, skills in order, and max
 * and current HP, in total (null if it has none) and by hit location id. {@code tokenIds} are the character's tokens on
 * every map. {@code totalAp} and each location's {@code ap} are the base armor points, which the gear that is on adds
 * to. {@code tableId} is the hit location table the character uses (the campaign's first unless the sheet names
 * another; null when the campaign has none), and {@code locations} are those of that table. {@code description} is the
 * Markdown description the character's tokens share, which everybody who sees one of them sees ("" for none).
 * {@code fields} are the values of the campaign's attributes by key, only those the sheet has. {@code resources} are
 * the campaign's resources the character has, in the campaign's order, with how much it has of each.
 */
public record CharacterSheetDto(UUID characterId, List<UUID> tokenIds, List<StatValue> stats, List<Skill> skills,
                                Hp total, List<LocationHp> locations, int totalAp, List<GearDto> gear, UUID tableId,
                                String description, List<Value> values, Map<String, String> fields,
                                List<ResourceDto> resources) {

    /** The sheet of a character that has none yet: nothing on it. */
    public static CharacterSheetDto empty(UUID characterId, List<UUID> tokenIds) {
        return empty(characterId, tokenIds, List.of());
    }

    /** The sheet of a character that has none yet: nothing on it but the resources it starts with. */
    public static @NonNull CharacterSheetDto empty(UUID characterId, List<UUID> tokenIds, List<ResourceDto> resources) {
        return new CharacterSheetDto(characterId, tokenIds, List.of(), List.of(), null, List.of(), 0, List.of(), null,
                "", List.of(), Map.of(), resources);
    }

    /**
     * A campaign's derived value worked out for the sheet, shown at the end of its {@code section} ("none": in no
     * section): the {@code value}, or null with the {@code error} when it cannot be worked out (e.g. the sheet has no
     * value for a stat it reads).
     */
    public record Value(String name, String section, String value, String error) {
    }

    /** {@code modifier} is a temporary change on top of the value, e.g. -4; 0 when there is none. */
    public record StatValue(UUID statId, int value, int modifier) {
    }

    /**
     * {@code experience} is what the character has collected in the skill, from 0 up. {@code heldExperience} is what
     * the GM has given and not granted yet; only the GM gets it, and only when there is some.
     */
    public record Skill(String name, int value, int experience, Integer heldExperience) {
    }

    public record Hp(int max, int current) {
    }

    public record LocationHp(UUID locationId, int max, int current, int ap) {

        public LocationHp(UUID locationId, int max, int current) {
            this(locationId, max, current, 0);
        }
    }
}
