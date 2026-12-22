package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What the gear that is on adds to a sheet's stats and skills; gear that is off adds nothing. */
class CharacterSheetGearTests {

    private final UUID strength = UUID.randomUUID();
    private final UUID dexterity = UUID.randomUUID();

    @Test
    void theGearThatIsOnAddsUpPerStat() {
        CharacterSheet sheet = sheetWith(
                gear(true, List.of(new GearEffects.StatChange(strength, 2), new GearEffects.StatChange(dexterity, -1)),
                        List.of()),
                gear(true, List.of(new GearEffects.StatChange(strength, 1)), List.of()),
                gear(false, List.of(new GearEffects.StatChange(strength, 10)), List.of()));

        assertThat(sheet.gearStatChange(strength)).isEqualTo(3);
        assertThat(sheet.gearStatChange(dexterity)).isEqualTo(-1);
        assertThat(sheet.gearStatChange(UUID.randomUUID())).isZero();
    }

    @Test
    void theGearThatIsOnAddsUpPerSkill_byNameInAnyCase() {
        CharacterSheet sheet = sheetWith(
                gear(true, List.of(), List.of(new GearEffects.SkillChange("Climb", 5),
                        new GearEffects.SkillChange(null, 7))),
                gear(true, List.of(), List.of(new GearEffects.SkillChange("CLIMB", 1))),
                gear(false, List.of(), List.of(new GearEffects.SkillChange("Climb", 10))));

        assertThat(sheet.gearSkillChange("climb")).isEqualTo(6);
        assertThat(sheet.gearSkillChange("Swim")).isZero();
    }

    private static CharacterSheet sheetWith(SheetGear... gear) {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), UUID.randomUUID());
        sheet.setGear(List.of(gear));
        return sheet;
    }

    private static SheetGear gear(boolean on, List<GearEffects.StatChange> stats,
                                  List<GearEffects.SkillChange> skills) {
        return new SheetGear(UUID.randomUUID(), "Ring", on, new GearEffects(List.of(), stats, skills));
    }
}
