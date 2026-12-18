package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.jspecify.annotations.NonNull;

import java.util.UUID;

/**
 * A piece of gear on a sheet, its changes applying only while it is on ({@code active}). A weapon also has its
 * {@link WeaponStats}: damage, skill and durability left (null: not a weapon). Kept in the sheet's
 * {@link SheetData}; changed by replacing it ({@code with...}).
 *
 * @param id      what requests name it by, kept as long as the piece is on the sheet
 * @param effects what it changes while it is on (missing: nothing)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SheetGear(UUID id, String name, boolean active, GearEffects effects, WeaponStats weapon) {

    public SheetGear {
        effects = effects == null ? GearEffects.NONE : effects;
    }

    public SheetGear(UUID id, String name, boolean active, GearEffects effects) {
        this(id, name, active, effects, null);
    }

    /** Whether it is a weapon (not named as a getter, which the JSON would take for a property). */
    public boolean hasWeaponStats() {
        return weapon != null;
    }

    public @NonNull SheetGear withActive(boolean active) {
        return new SheetGear(id, name, active, effects, weapon);
    }

    public @NonNull SheetGear withEffects(GearEffects effects) {
        return new SheetGear(id, name, active, effects, weapon);
    }

    public @NonNull SheetGear withWeapon(WeaponStats weapon) {
        return new SheetGear(id, name, active, effects, weapon);
    }
}
