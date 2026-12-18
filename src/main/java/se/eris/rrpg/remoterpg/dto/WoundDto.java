package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.TokenWound;

/**
 * A hit location (or Total HP) of a token's character below its max HP; {@code down} when at 0 HP or below, and how
 * hurt it is as a {@link Level}. The HP numbers are for the GM only and left out for the players.
 */
public record WoundDto(String name, boolean down, Integer currentHp, Integer maxHp, Level level) {

    /** How much of its max HP a location has lost: under 20%, under 60%, under all of it, or all of it. */
    public enum Level { LIGHT, WOUNDED, HEAVY, DOWN }

    public WoundDto(String name, boolean down, @Nullable Integer currentHp, @Nullable Integer maxHp) {
        this(name, down, currentHp, maxHp, currentHp == null || maxHp == null
                ? (down ? Level.DOWN : Level.LIGHT) : level(currentHp, maxHp));
    }

    public static @NonNull WoundDto from(TokenWound w) {
        return new WoundDto(w.getName(), w.getCurrentHp() <= 0, w.getCurrentHp(), w.getMaxHp());
    }

    public @NonNull WoundDto redacted() {
        return new WoundDto(name, down, null, null, level);
    }

    static Level level(int currentHp, int maxHp) {
        if (currentHp <= 0 || maxHp <= 0) {
            return Level.DOWN;
        }
        long lost = (long) maxHp - currentHp;
        if (lost * 5 < maxHp) {
            return Level.LIGHT;
        }
        return lost * 5 < maxHp * 3L ? Level.WOUNDED : Level.HEAVY;
    }
}
