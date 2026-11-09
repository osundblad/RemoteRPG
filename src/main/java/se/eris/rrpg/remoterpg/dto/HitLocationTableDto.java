package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * One of the campaign's hit location tables (humanoid, four-legged animal, ...): the number of sides of the die its
 * hit locations are rolled with, the locations in the GM's order, and {@code totalBox}, where Total HP sits in its
 * figure of a body (null: not placed). When the tables are saved, one without an id is the existing table of the same
 * name (ignoring case), if any, else a new one.
 */
public record HitLocationTableDto(UUID id, String name, int die, List<HitLocationDto> locations,
                                  HitLocationDto.Box totalBox) {
}
