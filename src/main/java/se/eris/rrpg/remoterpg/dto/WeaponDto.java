package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TokenWeapon;
import se.eris.rrpg.remoterpg.domain.WeaponStats;

/** A weapon a token's character has on: its name, damage and durability (null: none, or not told). */
public record WeaponDto(String name, String damage, Integer durability, Integer durabilityMax) {

    public static WeaponDto from(TokenWeapon w) {
        WeaponStats s = w.getStats();
        return new WeaponDto(w.getName(), s.damage(), s.durability(), s.durabilityMax());
    }

    public WeaponDto redacted() {
        return new WeaponDto(name, null, null, null);
    }
}
