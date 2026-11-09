package se.eris.rrpg.remoterpg.domain;

import java.util.List;
import java.util.UUID;

/**
 * What a piece of gear changes while it is on: armor points (may be negative) at hit locations, and stats (by id) and
 * skills (by name, ignoring case) up or down.
 */
public record GearEffects(List<ArmorChange> armor, List<StatChange> stats, List<SkillChange> skills) {

    public static final GearEffects NONE = new GearEffects(List.of(), List.of(), List.of());

    public GearEffects {
        armor = armor == null ? List.of() : List.copyOf(armor);
        stats = stats == null ? List.of() : List.copyOf(stats);
        skills = skills == null ? List.of() : List.copyOf(skills);
    }

    /**
     * {@code ap} armor points at the hit location with the {@code location} number; null: at every location, or at
     * Total HP when hit locations are not used.
     */
    public record ArmorChange(Integer location, int ap) {
    }

    public record StatChange(UUID statId, int change) {
    }

    public record SkillChange(String name, int change) {
    }
}
