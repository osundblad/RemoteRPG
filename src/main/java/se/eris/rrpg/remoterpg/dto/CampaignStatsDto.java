package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** GM: the campaign's stats, with how many sheets have a value for each (to warn before deleting one). */
public record CampaignStatsDto(List<CampaignStatDto> stats, Map<UUID, Long> sheetCounts) {
}
