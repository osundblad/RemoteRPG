package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * A rest the PCs were given: which ({@code rest}, as the campaign names it), the PCs' {@code names} in order, and the
 * {@code undoId} that takes it back (the id of its line in the Dice log too). When it moved the in-game time on, from
 * when ({@code from}) to when ({@code to}), in seconds from Day 1 at 00:00; else both null.
 */
public record RestDto(UUID undoId, String rest, List<String> names, Long from, Long to) {
}
