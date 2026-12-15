package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * Hit location tables to copy into the campaign, as a table project's library of bodies gives them: only those whose
 * names the campaign lacks are added.
 */
public record AddHitLocationTablesRequest(List<HitLocationTableDto> tables) {
}
