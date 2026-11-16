package se.eris.rrpg.remoterpg.domain;

import java.util.List;

/**
 * A value every PC/NPC sheet shows, worked out from the sheet's stats by the campaign's {@code formula}, an expression
 * (see {@link se.eris.rrpg.remoterpg.generator.engine.DiceExpression}) that reads the stats by abbreviation, e.g.
 * {@code $STY + $STO > 25 ? '+T6' : ''}. It is shown at the end of the sheet's {@code section}.
 */
public record DerivedValue(String name, String section, String formula) {

    /** The sheet sections a derived value can be shown in. */
    public static final List<String> SECTIONS = List.of("stats", "skills", "hp", "gear", "weapons");
}
