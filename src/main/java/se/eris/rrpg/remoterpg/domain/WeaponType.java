package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.Locale;

/**
 * How a weapon is used: in close combat ({@code melee}), thrown ({@code thrown}), or shooting from afar
 * ({@code ranged}). Written in lower case in files and JSON; read ignoring case, and what is none of them reads as no
 * type, as a file's other values that cannot be used are left out.
 */
public enum WeaponType {
    MELEE,
    THROWN,
    RANGED;

    /** The type named {@code text} (ignoring case and surrounding spaces); null for none of them. */
    @JsonCreator
    public static @Nullable WeaponType of(@Nullable String text) {
        if (text == null) {
            return null;
        }
        String name = text.trim().toUpperCase(Locale.ROOT);
        for (WeaponType type : values()) {
            if (type.name().equals(name)) {
                return type;
            }
        }
        return null;
    }

    /** The name files and JSON use. */
    @JsonValue
    public @NonNull String key() {
        return name().toLowerCase(Locale.ROOT);
    }
}
