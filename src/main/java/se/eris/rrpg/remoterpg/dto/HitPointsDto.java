package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;

import java.util.List;

/**
 * The campaign's hit point settings: whether they are tracked, whether there is Total HP, whether the hit locations are
 * used, and the hit location tables in the GM's order (kept while not used); the first is the one of sheets without a
 * table of their own. Total HP without locations is D&D style. With {@code locationsReduceTotal} (missing: off),
 * damage to a hit location also comes off Total HP, and healing it puts it back. With {@code armorEnabled} (missing:
 * off; only with hit points) PCs/NPCs have armor points, per hit location when those are used. With
 * {@code hitRollsInLog} (missing: on) a hit location rolled with the figure's roll button is rolled in the dice log;
 * when off, only in the figure.
 */
public record HitPointsDto(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed,
                           List<HitLocationTableDto> tables, Boolean locationsReduceTotal, Boolean armorEnabled,
                           Boolean hitRollsInLog) {

    /** The name of the table a new campaign gets, and that of the only table of files from before there were more. */
    public static final String DEFAULT_TABLE = "Humanoid";

    public HitPointsDto {
        locationsReduceTotal = locationsReduceTotal != null && locationsReduceTotal;
        armorEnabled = enabled && armorEnabled != null && armorEnabled;
        hitRollsInLog = hitRollsInLog == null || hitRollsInLog;
    }

    /** Settings that roll hit locations in the dice log. */
    public HitPointsDto(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed,
                        List<HitLocationTableDto> tables, Boolean locationsReduceTotal, Boolean armorEnabled) {
        this(enabled, totalHpUsed, hitLocationsUsed, tables, locationsReduceTotal, armorEnabled, null);
    }

    /** Settings with a single table, called {@value #DEFAULT_TABLE}. */
    public HitPointsDto(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed, int die,
                        List<HitLocationDto> locations, Boolean locationsReduceTotal, HitLocationDto.Box totalBox,
                        Boolean armorEnabled) {
        this(enabled, totalHpUsed, hitLocationsUsed,
                List.of(new HitLocationTableDto(null, DEFAULT_TABLE, die, locations, totalBox)), locationsReduceTotal,
                armorEnabled);
    }

    public HitPointsDto(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed, int die,
                        List<HitLocationDto> locations, Boolean locationsReduceTotal, HitLocationDto.Box totalBox) {
        this(enabled, totalHpUsed, hitLocationsUsed, die, locations, locationsReduceTotal, totalBox, false);
    }

    public HitPointsDto(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed, int die,
                        List<HitLocationDto> locations, Boolean locationsReduceTotal) {
        this(enabled, totalHpUsed, hitLocationsUsed, die, locations, locationsReduceTotal, null);
    }

    public HitPointsDto(boolean enabled, boolean totalHpUsed, boolean hitLocationsUsed, int die,
                        List<HitLocationDto> locations) {
        this(enabled, totalHpUsed, hitLocationsUsed, die, locations, false, null);
    }

    /** The first table, which sheets without a table of their own use; null when there is none. */
    @JsonIgnore
    public HitLocationTableDto defaultTable() {
        return tables == null || tables.isEmpty() ? null : tables.getFirst();
    }
}
