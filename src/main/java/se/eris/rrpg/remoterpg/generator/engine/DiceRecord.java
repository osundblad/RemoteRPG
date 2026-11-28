package se.eris.rrpg.remoterpg.generator.engine;

import java.util.function.IntUnaryOperator;

/**
 * Dice for a {@link DiceExpression} that keep what they rolled, so a roll can be shown die by die: each die rolled is
 * one call of {@link #applyAsInt}, and the dice an expression rolled but did not count (the lower ones of
 * {@code ndh(1, 2, 20)}) are told to {@link #dropped} once it knows which.
 */
public interface DiceRecord extends IntUnaryOperator {

    /** A die of {@code sides} that came up {@code face} and does not count. */
    void dropped(int sides, int face);
}
