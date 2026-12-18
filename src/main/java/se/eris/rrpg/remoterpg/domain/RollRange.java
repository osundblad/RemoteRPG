package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

import java.util.List;

/** The rolls {@code from..to} (both included) of a {@link HitRoll}'s die that hit a {@link HitLocation}. */
public record RollRange(int from, int to) {

    /** The ranges of a location of a table rolled for in one way (see {@link HitRoll#only}): this one. */
    public static @NonNull List<RollRange> only(int from, int to) {
        return List.of(new RollRange(from, to));
    }
}
