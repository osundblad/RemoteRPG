package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Rolls from the sheet of the token {@code tokenId}'s character: a test of a skill ({@code name} is its name) or of a
 * stat ({@code name} is its id), judged by the campaign's test rules, or the damage of a weapon on the sheet
 * ({@code name} is the id of the weapon's gear).
 */
public record SheetRollCommand(UUID tokenId, Kind kind, String name) {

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
