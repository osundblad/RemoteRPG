package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * What copying hit location tables into the campaign did: the names of the tables added, in order ({@code added}), and
 * of those left out because the campaign had as many tables as it may have ({@code full}), with the campaign's hit
 * point settings as stored after. A table left out because the campaign had one of its name already is in neither.
 */
public record AddedHitLocationTablesDto(List<String> added, List<String> full, HitPointsDto hitPoints) {
}
