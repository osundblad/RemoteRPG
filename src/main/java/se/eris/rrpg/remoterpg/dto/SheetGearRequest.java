package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * Changes the gear on a sheet, one of: {@code fromLibrary}, the id of a piece of the campaign's gear, adds a copy of
 * it (on); {@code add} adds new gear of the player's or GM's own; {@code gearId} turns the sheet's gear with that id
 * on or off ({@code active}).
 */
public record SheetGearRequest(UUID fromLibrary, UUID gearId, Boolean active, List<GearDto> add) {

    public SheetGearRequest(UUID fromLibrary, UUID gearId, Boolean active) {
        this(fromLibrary, gearId, active, null);
    }
}
