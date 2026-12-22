package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * Something a character spends and gets back, which the campaign defines for its sheets: magic points, spell slots,
 * arrows, luck, or a meta-currency the GM hands out (Bennies, Inspiration). Each sheet keeps how much it has
 * ({@link ResourceValue}); the campaign says up to how much and when it comes back.
 *
 * <p>Its maximum is one of: a number ({@code max}), a formula reading the sheet's stats and attributes
 * ({@code formula}, e.g. {@code $POW}), each character's own ({@code ownMax}: a sheet without one does not have the
 * resource), or none (all three missing: a counter, such as arrows).
 *
 * @param id          what sheets keep their values by, so that renaming the resource keeps them
 * @param name        what the sheet calls it; what files and sheet layouts refer to it by
 * @param max         the maximum, the same for every character, or null
 * @param formula     the maximum worked out from each sheet's stats and attributes, or null
 * @param ownMax      each character has a maximum of its own (default false)
 * @param pcsOnly     only PCs have it, NPCs not (default false)
 * @param rest        the name of the campaign's rest ({@link Rest}) that brings it back, or null when nothing does
 * @param restEmpties a rest empties it rather than filling it, and it starts empty: something that counts up, such as
 *                    failed death saves or stress (default false)
 * @param everyone    everybody sees how much each PC has, and its changes go in the Dice log (default false)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record Resource(UUID id, String name, Integer max, String formula, Boolean ownMax, Boolean pcsOnly,
                       String rest, Boolean restEmpties, Boolean everyone) {

    /** The most a resource can hold, and the highest number a maximum can be. */
    public static final int MOST = 999;

    public Resource {
        formula = formula == null || formula.isBlank() ? null : formula.strip();
        ownMax = Boolean.TRUE.equals(ownMax);
        pcsOnly = Boolean.TRUE.equals(pcsOnly);
        rest = rest == null || rest.isBlank() ? null : rest.strip();
        restEmpties = Boolean.TRUE.equals(restEmpties);
        everyone = Boolean.TRUE.equals(everyone);
    }

    /** Whether a character with a PC token ({@code pc}) or else an NPC's has it, whatever its sheet says. */
    public boolean isFor(boolean pc) {
        return pc || !pcsOnly;
    }

    /**
     * What it starts with, and what the rest that brings it back leaves, with this maximum (null for none): full, or
     * empty when it counts up.
     */
    public int startOf(@Nullable Integer max) {
        return restEmpties || max == null ? 0 : max;
    }
}
