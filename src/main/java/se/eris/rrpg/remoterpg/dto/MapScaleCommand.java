package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.SquareScale;

/** How long a square is on a map; null {@code scale} for as long as the campaign's. */
public record MapScaleCommand(SquareScale scale) {
}
