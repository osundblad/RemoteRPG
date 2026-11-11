package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * Changes the gear on a sheet, one of: {@code fromLibrary}, the id of a piece of the campaign's gear, adds a copy of
 * it (on); {@code add} adds new gear of the player's or GM's own; {@code gearId} turns the sheet's gear with that id
 * on or off ({@code active}), or sets the durability of the weapon with that id ({@code durability}).
 */
public record SheetGearRequest(UUID fromLibrary, UUID gearId, Boolean active, List<GearDto> add, Integer durability) {

    public SheetGearRequest(UUID fromLibrary, UUID gearId, Boolean active, List<GearDto> add) {
        this(fromLibrary, gearId, active, add, null);
    }

    public SheetGearRequest(UUID fromLibrary, UUID gearId, Boolean active) {
        this(fromLibrary, gearId, active, null, null);
    }
}
