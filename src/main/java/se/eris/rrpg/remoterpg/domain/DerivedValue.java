package se.eris.rrpg.remoterpg.domain;

import java.util.List;

/**
 * A value every PC/NPC sheet shows, worked out from the sheet's stats by the campaign's {@code formula}, an expression
 * (see {@link se.eris.rrpg.remoterpg.generator.engine.DiceExpression}) that reads the stats by abbreviation, e.g.
 * {@code $STY + $STO > 25 ? '+T6' : ''}. It is shown at the end of the sheet's {@code section};
 * in section {@link #NO_SECTION} it is only for text to use by {@code {name}} and for a layout to place on its own.
 */
public record DerivedValue(String name, String section, String formula) {

    /** The section of a derived value that no section shows. */
    public static final String NO_SECTION = "none";

    /** The sheet sections a derived value can be shown in, or none. */
    public static final List<String> SECTIONS = List.of("stats", "skills", "hp", "gear", "weapons", NO_SECTION);
}
