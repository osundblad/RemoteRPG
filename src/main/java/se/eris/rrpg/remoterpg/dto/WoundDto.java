package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.TokenWound;

/**
 * A hit location (or Total HP) of a token's character below its max HP; {@code down} when at 0 HP or below. The HP
 * numbers are for the GM only and left out for the players.
 */
public record WoundDto(String name, boolean down, Integer currentHp, Integer maxHp) {

    public static WoundDto from(TokenWound w) {
        return new WoundDto(w.getName(), w.getCurrentHp() <= 0, w.getCurrentHp(), w.getMaxHp());
    }

    public WoundDto redacted() {
        return new WoundDto(name, down, null, null);
    }
}
