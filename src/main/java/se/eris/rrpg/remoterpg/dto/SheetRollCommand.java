package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Rolls from the sheet of the token {@code tokenId}'s character: a test of a skill ({@code name} is its name) or of a
 * stat ({@code name} is its id), judged by the campaign's test rules, or the damage of a weapon on the sheet
 * ({@code name} is the id of the weapon's gear). A test is rolled as hard as the campaign's {@code difficulty} of that
 * name (null: its first) and with the roller's modifier {@code mod} (null: 0, at most {@link #MAX_MOD} either way);
 * a weapon's damage leaves both out.
 */
public record SheetRollCommand(UUID tokenId, Kind kind, String name, String difficulty, Integer mod) {

    /** The largest modifier a roll may have, up or down. */
    public static final int MAX_MOD = 99;

    /** A test as hard as the campaign's first difficulty, without a modifier, or a weapon's damage. */
    public SheetRollCommand(UUID tokenId, Kind kind, String name) {
        this(tokenId, kind, name, null, null);
    }


    /** What on the sheet is rolled. */
    public enum Kind {
        /** A test of a skill. */
        SKILL,
        /** A test of a stat. */
        STAT,
        /** The damage of a weapon. */
        DAMAGE
    }
}
