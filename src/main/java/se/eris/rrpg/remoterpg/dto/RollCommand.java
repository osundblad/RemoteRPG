package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Rolls dice written as {@code 2d6+1}, or several separate rolls such as {@code d20 d20 d6+1} (see
 * {@link se.eris.rrpg.remoterpg.dice.DiceNotation}). A {@code hidden} roll is
 * seen only by the game master and the one who rolled it. With {@code forPcs} (GM only) the dice are rolled once for
 * each PC on the map {@code mapId}; left out, it is an ordinary roll.
 */
public record RollCommand(String notation, boolean hidden, UUID mapId, Boolean forPcs) {

    /** Whether the dice are rolled once for each PC. */
    public boolean rollsForPcs() {
        return Boolean.TRUE.equals(forPcs);
    }

    /** An ordinary roll. */
    public static RollCommand of(String notation, boolean hidden) {
        return new RollCommand(notation, hidden, null, false);
    }
}
