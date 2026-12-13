package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * How much of one of the campaign's resources a character has: {@code current} of {@code max} (null: no maximum, or
 * one that could not be worked out, with the {@code error} why). {@code current} may be above {@code max}: the GM can
 * give more, and a maximum worked out from the stats can drop.
 */
public record ResourceDto(UUID id, String name, int current, Integer max, String error) {
}
