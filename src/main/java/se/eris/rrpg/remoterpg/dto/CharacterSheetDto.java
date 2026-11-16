package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * A character's sheet, for the GM and the player controlling the PC: stat values by stat id, skills in order, and max
 * and current HP, in total (null if it has none) and by hit location id. {@code tokenIds} are the character's tokens on
 * every map. {@code totalAp} and each location's {@code ap} are the base armor points, which the gear that is on adds
 * to. {@code tableId} is the hit location table the character uses (the campaign's first unless the sheet names
 * another; null when the campaign has none), and {@code locations} are those of that table. {@code description} is the
 * Markdown description the character's tokens share, which everybody who sees one of them sees ("" for none).
 */
public record CharacterSheetDto(UUID characterId, List<UUID> tokenIds, List<StatValue> stats, List<Skill> skills,
                                Hp total, List<LocationHp> locations, int totalAp, List<GearDto> gear, UUID tableId,
                                String description, List<Value> values) {

    public CharacterSheetDto(UUID characterId, List<UUID> tokenIds, List<StatValue> stats, List<Skill> skills,
                             Hp total, List<LocationHp> locations) {
        this(characterId, tokenIds, stats, skills, total, locations, 0, List.of(), null, "", List.of());
    }

    public CharacterSheetDto(UUID characterId, List<UUID> tokenIds, List<StatValue> stats, List<Skill> skills,
                             Hp total, List<LocationHp> locations, int totalAp, List<GearDto> gear, UUID tableId,
                             String description) {
        this(characterId, tokenIds, stats, skills, total, locations, totalAp, gear, tableId, description, List.of());
    }

    /**
     * A campaign's derived value worked out for the sheet, shown at the end of its {@code section}: the {@code value},
     * or null with the {@code error} when it cannot be worked out (e.g. the sheet has no value for a stat it reads).
     */
    public record Value(String name, String section, String value, String error) {
    }

    /** {@code modifier} is a temporary change on top of the value, e.g. -4; 0 when there is none. */
    public record StatValue(UUID statId, int value, int modifier) {

        public StatValue(UUID statId, int value) {
            this(statId, value, 0);
        }
    }

    /**
     * {@code experience} is what the character has collected in the skill, from 0 up. {@code heldExperience} is what
     * the GM has given and not granted yet; only the GM gets it, and only when there is some.
     */
    public record Skill(String name, int value, int experience, Integer heldExperience) {

        public Skill(String name, int value, int experience) {
            this(name, value, experience, null);
        }
    }

    public record Hp(int max, int current) {
    }

    public record LocationHp(UUID locationId, int max, int current, int ap) {

        public LocationHp(UUID locationId, int max, int current) {
            this(locationId, max, current, 0);
        }
    }
}
