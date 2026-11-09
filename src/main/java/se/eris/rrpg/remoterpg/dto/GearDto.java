package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.CampaignGear;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.GearEffects.ArmorChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.SkillChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.StatChange;

import java.util.List;
import java.util.UUID;

/**
 * A piece of gear: in the campaign's library ({@code active} null), or on a sheet, where its changes apply while it is
 * {@code active}. Armor points (may be negative) by hit location number (null: every location), stats by id and
 * skills by name up or down. {@code id} is null for a new piece.
 */
public record GearDto(UUID id, String name, Boolean active, List<ArmorChange> armor, List<StatChange> stats,
                      List<SkillChange> skills) {

    public GearDto {
        armor = armor == null ? List.of() : armor;
        stats = stats == null ? List.of() : stats;
        skills = skills == null ? List.of() : skills;
    }

    public GearEffects effects() {
        return new GearEffects(armor, stats, skills);
    }

    public static GearDto from(CampaignGear gear) {
        GearEffects e = gear.getEffects();
        return new GearDto(gear.getId(), gear.getName(), null, e.armor(), e.stats(), e.skills());
    }

    public static GearDto from(CharacterSheet.Gear gear) {
        GearEffects e = gear.getEffects();
        return new GearDto(gear.getId(), gear.getName(), gear.isActive(), e.armor(), e.stats(), e.skills());
    }
}
