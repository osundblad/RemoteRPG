package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.CampaignGear;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.GearEffects.ArmorChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.SkillChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.StatChange;
import se.eris.rrpg.remoterpg.domain.WeaponStats;

import java.util.List;
import java.util.UUID;

/**
 * A piece of gear: in the campaign's library ({@code active} null), or on a sheet, where its changes apply while it is
 * {@code active}. Armor points (may be negative) by hit location number (null: every location), stats by id and
 * skills by name up or down. {@code id} is null for a new piece. A {@code weapon} also has {@code damage}, e.g. "1T8",
 * on a sheet a {@code durability} that wears down from {@code durabilityMax} (null: none; in the library copies start
 * at the max), and the name of the sheet's {@code skill} it is used with (null: none). What is not a weapon has none of
 * them.
 */
public record GearDto(UUID id, String name, Boolean active, List<ArmorChange> armor, List<StatChange> stats,
                      List<SkillChange> skills, Boolean weapon, String damage, Integer durability,
                      Integer durabilityMax, String skill) {

    public GearDto {
        armor = armor == null ? List.of() : armor;
        stats = stats == null ? List.of() : stats;
        skills = skills == null ? List.of() : skills;
        weapon = Boolean.TRUE.equals(weapon);
        if (!weapon) {
            damage = null;
            durability = null;
            durabilityMax = null;
            skill = null;
        } else {
            damage = damage == null || damage.trim().isEmpty() ? null : damage.trim();
            skill = skill == null || skill.trim().isEmpty() ? null : skill.trim();
        }
    }

    public GearDto(UUID id, String name, Boolean active, List<ArmorChange> armor, List<StatChange> stats,
                   List<SkillChange> skills, Boolean weapon, String damage, Integer durability,
                   Integer durabilityMax) {
        this(id, name, active, armor, stats, skills, weapon, damage, durability, durabilityMax, null);
    }

    public GearDto(UUID id, String name, Boolean active, List<ArmorChange> armor, List<StatChange> stats,
                   List<SkillChange> skills) {
        this(id, name, active, armor, stats, skills, false, null, null, null, null);
    }

    public GearEffects effects() {
        return new GearEffects(armor, stats, skills);
    }

    /** Null when it is not a weapon. */
    public WeaponStats weaponStats() {
        return weapon ? new WeaponStats(damage, skill, durabilityMax, durability) : null;
    }

    public static GearDto from(CampaignGear gear) {
        return from(gear.getId(), gear.getName(), null, gear.getEffects(), gear.getWeapon());
    }

    public static GearDto from(CharacterSheet.Gear gear) {
        return from(gear.getId(), gear.getName(), gear.isActive(), gear.getEffects(), gear.getWeapon());
    }

    private static GearDto from(UUID id, String name, Boolean active, GearEffects e, WeaponStats w) {
        return w == null
                ? new GearDto(id, name, active, e.armor(), e.stats(), e.skills())
                : new GearDto(id, name, active, e.armor(), e.stats(), e.skills(), true, w.damage(), w.durability(),
                        w.durabilityMax(), w.skill());
    }
}
