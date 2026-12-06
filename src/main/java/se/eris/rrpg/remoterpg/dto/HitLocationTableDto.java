package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.HitRoll;

import java.util.List;
import java.util.UUID;

/**
 * One of the campaign's hit location tables (humanoid, four-legged animal, ...): the ways its hit locations are rolled
 * for ({@code rolls}: melee, ranged, ..., each with its die), the locations in the GM's order (each with a range of
 * every roll), {@code totalBox}, where Total HP sits in its figure of a body, and {@code rollBox}, where the button
 * that rolls a hit location sits in it (null: not placed). When the tables are saved, one without an id is the
 * existing table of the same name (ignoring case), if any, else a new one.
 */
public record HitLocationTableDto(UUID id, String name, List<HitRoll> rolls, List<HitLocationDto> locations,
                                  HitLocationDto.Box totalBox, HitLocationDto.Box rollBox) {

    /** A table without a roll button. */
    public HitLocationTableDto(UUID id, String name, List<HitRoll> rolls, List<HitLocationDto> locations,
                               HitLocationDto.Box totalBox) {
        this(id, name, rolls, locations, totalBox, null);
    }
}
