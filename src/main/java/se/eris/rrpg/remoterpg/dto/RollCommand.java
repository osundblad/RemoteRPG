package se.eris.rrpg.remoterpg.dto;

/**
 * Rolls dice written as {@code 2d6+1} (see {@link se.eris.rrpg.remoterpg.dice.DiceNotation}). A {@code hidden} roll is
 * seen only by the game master and the one who rolled it.
 */
public record RollCommand(String notation, boolean hidden) {
}
