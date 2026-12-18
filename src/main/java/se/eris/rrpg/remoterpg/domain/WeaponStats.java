package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

/**
 * What makes a piece of gear a weapon, kept as JSON: its {@code damage}, e.g. "1T8", the name of the sheet's
 * {@code skill} it is used with (ignoring case), and its {@code durability} left, which wears down from
 * {@code durabilityMax} (in the library: copies start at the max, and there is none left), and its {@code type}:
 * melee, thrown or ranged. Null: none of it. Blank texts are null.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonIgnoreProperties(ignoreUnknown = true)
public record WeaponStats(String damage, String skill, Integer durabilityMax, Integer durability, WeaponType type) {

    public static final WeaponStats NONE = new WeaponStats(null, null, null, null, null);

    public WeaponStats {
        damage = blankToNull(damage);
        skill = blankToNull(skill);
    }

    /** A weapon of no type. */
    public WeaponStats(String damage, String skill, Integer durabilityMax, Integer durability) {
        this(damage, skill, durabilityMax, durability, null);
    }

    public @NonNull WeaponStats withDurability(Integer durability) {
        return new WeaponStats(damage, skill, durabilityMax, durability, type);
    }

    private static @Nullable String blankToNull(@Nullable String text) {
        return text == null || text.isBlank() ? null : text.trim();
    }
}
