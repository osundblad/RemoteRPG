package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

import java.util.List;

/**
 * One way of rolling for a hit location on a {@link HitLocationTable} (melee, ranged, ...): its name, unique in the
 * table ignoring case, and the number of sides of its die. Each {@link HitLocation} of the table has a range of it.
 */
public record HitRoll(String name, int die) {

    /** What a table's one hit roll is called when nobody named it (and the first of a new or older table). */
    public static final String DEFAULT_NAME = "Melee";

    /** The hit rolls of a table rolled for in one way, on a {@code die}: one, called {@value #DEFAULT_NAME}. */
    public static @NonNull List<HitRoll> only(int die) {
        return List.of(new HitRoll(DEFAULT_NAME, die));
    }
}
