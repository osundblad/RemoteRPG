package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TokenWeapon;

/** A weapon a token's character has on: its name, damage and durability (null: none, or not told). */
public record WeaponDto(String name, String damage, Integer durability, Integer durabilityMax) {

    public static WeaponDto from(TokenWeapon w) {
        return new WeaponDto(w.getName(), w.getDamage(), w.getDurability(), w.getDurabilityMax());
    }

    public WeaponDto redacted() {
        return new WeaponDto(name, null, null, null);
    }
}
