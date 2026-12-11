package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.Distances;

/** How the campaign counts distances, saved or as stored; null {@code distances} saves the defaults. */
public record DistancesRequest(Distances distances) {
}
