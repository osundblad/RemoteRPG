package se.eris.rrpg.remoterpg.generator.engine;

import java.util.function.IntUnaryOperator;

/**
 * Dice for a {@link DiceExpression} that keep what they rolled, so a roll can be shown die by die: each die is one
 * call of {@link #applyAsInt}, and once the dice written together ({@code 4d6kh3}, {@code ndl(1, 2, 20)}, a
 * {@code d(6)}) are all rolled, {@link #rolled} is told what came of them: every die, which were dropped, which
 * exploded and which succeeded.
 */
public interface DiceRecord extends IntUnaryOperator {

    /** Dice written together that were rolled. */
    void rolled(DiceTerm.Rolled dice);
}
