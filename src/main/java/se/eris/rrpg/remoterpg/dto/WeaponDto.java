package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.TokenWeapon;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.domain.WeaponType;

/**
 * A weapon a token's character has on: its name, damage and durability (null: none, or not told), and its type (null:
 * none), which everybody is told, as its name.
 */
public record WeaponDto(String name, String damage, Integer durability, Integer durabilityMax, WeaponType type) {

    public static @NonNull WeaponDto from(TokenWeapon w) {
        WeaponStats s = w.getStats();
        return new WeaponDto(w.getName(), s.damage(), s.durability(), s.durabilityMax(), s.type());
    }

    public @NonNull WeaponDto redacted() {
        return new WeaponDto(name, null, null, null, type);
    }
}
